"""Backups of the books (issue 138): the database and every uploaded file, checked before a copy counts.

A backup is one file, ``cardlot-checked-<date-time>.db``. It gets that name only after it passed its check, so a
half-written or damaged copy never looks like a backup. The uploaded files don't change once saved, so all backups in
a folder share one copy of them, in ``files`` next to the databases. Only uploads.forget_buyers changes one, and the
copy follows because the size differs.
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import threading
from collections.abc import Iterable, Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from ..errors import BookkeepingError

SQLITE_URL_PREFIX = "sqlite:///"
CHECKED_PREFIX = "cardlot-checked-"
BEFORE_UPDATE = "cardlot-before-update.db"
STAMP_FORMAT = "%Y%m%d-%H%M%S"
FILES_FOLDER = "files"
UNFINISHED_SUFFIX = ".cardlot-part"
# Touched each time the second folder is up to date, so its age says when that last was, even with the folder gone.
SECOND_COPY_MARK = "second-copy-made"
# The second folder picked in Settings › Backups (#256): one line, the folder's full path.
SECOND_FOLDER_CHOICE = "second-folder.txt"

BACK_UP_AFTER = timedelta(days=1)
DAYS_KEPT = 14
MONTH_ENDS_KEPT = 12

_one_at_a_time = threading.Lock()


@dataclass(frozen=True)
class BackupPlan:
    """What is backed up, and where to."""

    db_url: str
    files_dir: Path | None
    backups_dir: Path
    second_dir: Path | None = None  # set with CARDLOT_BACKUP_DIR
    # False for the practice copy, so practice books never land among the real backups (#256), and online, where the
    # server's folders aren't the customer's to pick from: one could be another business's (#443).
    choice_allowed: bool = True

    @property
    def chosen_dir(self) -> Path | None:
        """The second folder picked in Settings › Backups (#256), kept in the backups folder."""
        if not self.choice_allowed:
            return None
        try:
            text = (self.backups_dir / SECOND_FOLDER_CHOICE).read_text(encoding="utf-8").strip()
        except OSError:
            return None
        return Path(text) if text else None

    @property
    def second_folder(self) -> Path | None:
        """Where the second copy goes: the folder picked in Settings wins over CARDLOT_BACKUP_DIR."""
        return self.chosen_dir or self.second_dir


@dataclass(frozen=True)
class Backup:
    path: Path
    made_at: datetime
    checked: bool = True


@dataclass(frozen=True)
class Contents:
    """Counted in the original and again in the copy."""

    journal_entries: int
    cards: int


def is_running() -> bool:
    return _one_at_a_time.locked()


def back_up(plan: BackupPlan) -> Backup:
    """Make a checked backup in the backups folder now, then clear out the old ones."""
    source = sqlite_path(plan.db_url)
    with _one_at_a_time, _plain_reasons("The backup was not made"):
        plan.backups_dir.mkdir(parents=True, exist_ok=True)
        made_at = datetime.now(UTC)
        target = plan.backups_dir / f"{CHECKED_PREFIX}{made_at:{STAMP_FORMAT}}.db"
        with _finished_or_gone(target) as unfinished:
            expected = _copy_database(source, unfinished)
            _check(unfinished, expected)
            if plan.files_dir is not None:
                copy_new_files(plan.files_dir, plan.backups_dir / FILES_FOLDER)
    with _plain_reasons("The backup was made, but the old ones could not be deleted"):
        _remove_old(plan.backups_dir)
    return Backup(target, made_at.replace(microsecond=0))


def keep_until_next_update(backup: Path) -> Path:
    """The way back of an update (server_updater.py), under a name that the clean-up of old backups leaves alone. It is
    the same file, not a copy, so it takes no extra room."""
    kept = backup.with_name(BEFORE_UPDATE)
    with _plain_reasons("The backup was made, but could not be kept for the update"):
        kept.unlink(missing_ok=True)
        os.link(backup, kept)
    return kept


def copy_to_second_folder(plan: BackupPlan) -> None:
    """Put the newest good backup in the second folder too, unless it is there already."""
    newest = newest_good(plan.backups_dir)
    second = plan.second_folder
    if second is None or newest is None:
        return
    with _one_at_a_time, _plain_reasons("The second copy of the backup was not made"):
        # Never created here: a missing folder means the drive or the synced folder is gone, not that it is new.
        if not second.is_dir():
            raise BookkeepingError(f"The second backup folder can't be found: {second}")
        target = second / newest.path.name
        if target.exists():
            (plan.backups_dir / SECOND_COPY_MARK).touch()
            return
        with _finished_or_gone(target) as unfinished:
            shutil.copyfile(newest.path, unfinished)
            _check(unfinished, count_contents(newest.path))
            copy_new_files(plan.backups_dir / FILES_FOLDER, second / FILES_FOLDER)
        (plan.backups_dir / SECOND_COPY_MARK).touch()
    with _plain_reasons("The second copy was made, but the old ones could not be deleted"):
        _remove_old(second)


def second_copy_last_worked(plan: BackupPlan) -> datetime | None:
    mark = plan.backups_dir / SECOND_COPY_MARK
    return datetime.fromtimestamp(mark.stat().st_mtime, UTC) if mark.exists() else None


def is_due(plan: BackupPlan) -> bool:
    newest = newest_good(plan.backups_dir)
    return newest is None or datetime.now(UTC) - newest.made_at > BACK_UP_AFTER


def good_backups(folder: Path) -> list[Backup]:
    """Every backup in the folder that passed its check, newest first."""
    found = []
    for path in folder.glob(f"{CHECKED_PREFIX}*.db"):
        try:
            stamp = datetime.strptime(path.stem.removeprefix(CHECKED_PREFIX), STAMP_FORMAT)
        except ValueError:
            continue  # someone's own copy, such as "cardlot-checked-20261221-080000 (1).db"
        found.append(Backup(path, stamp.replace(tzinfo=UTC)))
    return sorted(found, key=lambda backup: backup.made_at, reverse=True)


def all_copies(folder: Path) -> list[Backup]:
    """Good backups, and the copies that were never checked: from before backups were automatic, and from emptying the
    inventory for testing before #475. Newest first."""
    good = good_backups(folder)
    checked = {backup.path for backup in good}
    unchecked = [
        Backup(path, datetime.fromtimestamp(path.stat().st_mtime, UTC), checked=False)
        for path in folder.glob("cardlot-*.db")
        if path not in checked
    ]
    return sorted(good + unchecked, key=lambda backup: backup.made_at, reverse=True)


def newest_good(folder: Path) -> Backup | None:
    """Never one dated ahead, made while the computer's clock was wrong: until that day came, no new backup would be
    due and none would reach the second folder."""
    now = datetime.now(UTC)
    return next((backup for backup in good_backups(folder) if backup.made_at <= now), None)


def backups_to_keep(newest_first: list[Backup]) -> set[Backup]:
    """Everything from the newest day, the last one of each of the 14 newest days, and the last one of each of the 12
    newest finished months. Days and months are this computer's own, not UTC's."""
    if not newest_first:
        return set()
    last_of_day: dict[str, Backup] = {}
    last_of_month: dict[str, Backup] = {}
    for backup in newest_first:
        local = backup.made_at.astimezone()
        last_of_day.setdefault(f"{local:%Y-%m-%d}", backup)
        last_of_month.setdefault(f"{local:%Y-%m}", backup)
    newest_day = newest_first[0].made_at.astimezone().date()
    keep = {backup for backup in newest_first if backup.made_at.astimezone().date() == newest_day}
    keep.update(list(last_of_day.values())[:DAYS_KEPT])
    month_ends = list(last_of_month.values())[1:]  # the first is the month still going on
    keep.update(month_ends[:MONTH_ENDS_KEPT])
    return keep


def copy_new_files(source: Path, target: Path) -> None:
    """Copy what is not there yet. A different size means it was copied while still being written: copy it again."""
    for original in _files_in(source):
        copy = target / original.relative_to(source)
        if copy.exists() and copy.stat().st_size == original.stat().st_size:
            continue
        copy.parent.mkdir(parents=True, exist_ok=True)
        with _finished_or_gone(copy) as unfinished:
            shutil.copy2(original, unfinished)


def sqlite_path(db_url: str) -> Path:
    if not db_url.startswith(SQLITE_URL_PREFIX):
        raise BookkeepingError("backup works for the SQLite database; back up PostgreSQL with pg_dump.")
    return Path(db_url.removeprefix(SQLITE_URL_PREFIX))


def count_contents(database: Path) -> Contents:
    with closing(sqlite3.connect(database)) as connection:
        return _count(connection)


def _copy_database(source_path: Path, target: Path) -> Contents:
    """Copy with SQLite's own backup API, so a copy taken mid-write is still whole. Counting and copying happen in one
    read transaction, so work saved in between can't make a good copy look wrong."""
    with (
        closing(sqlite3.connect(source_path, isolation_level=None)) as source,
        closing(sqlite3.connect(target)) as copy,
    ):
        source.execute("BEGIN")
        contents = _count(source)
        source.backup(copy)
        # The live database keeps recent work in a second file (WAL). A backup has to be whole in one file.
        copy.execute("PRAGMA journal_mode=DELETE")
    return contents


def _count(connection: sqlite3.Connection) -> Contents:
    entries = connection.execute("SELECT COUNT(*) FROM journal_entries").fetchone()[0]
    return Contents(entries, connection.execute("SELECT COUNT(*) FROM cards").fetchone()[0])


def _check(copy: Path, expected: Contents) -> None:
    """Open the copy, let SQLite look for damage, and count what is in it."""
    with closing(sqlite3.connect(copy)) as connection:
        result = connection.execute("PRAGMA integrity_check").fetchone()[0]
        if result != "ok":
            raise BookkeepingError("The copy is damaged, so it was thrown away.")
        if _count(connection) != expected:
            raise BookkeepingError("The copy does not hold every journal entry and card, so it was thrown away.")


def _remove_old(folder: Path) -> None:
    """Only files this module made are ever deleted."""
    backups = good_backups(folder)
    keep = backups_to_keep(backups)
    for backup in backups:
        if backup not in keep:
            backup.path.unlink()
    for unfinished in folder.glob(f"{CHECKED_PREFIX}*.db{UNFINISHED_SUFFIX}"):
        # Left behind when the computer went off. A newer one may be another backup still being written.
        if datetime.now(UTC).timestamp() - unfinished.stat().st_mtime > BACK_UP_AFTER.total_seconds():
            unfinished.unlink()


def _files_in(folder: Path) -> Iterable[Path]:
    return (path for path in folder.rglob("*") if path.is_file() and not path.name.endswith(UNFINISHED_SUFFIX))


@contextmanager
def _finished_or_gone(target: Path) -> Iterator[Path]:
    """Write to the path given; it becomes ``target`` only when everything worked."""
    unfinished = target.with_name(target.name + UNFINISHED_SUFFIX)
    try:
        yield unfinished
        os.replace(unfinished, target)
    finally:
        unfinished.unlink(missing_ok=True)


@contextmanager
def _plain_reasons(what_failed: str) -> Iterator[None]:
    """Say why in words that stay the same on every try: a file name with the time in it would look like news."""
    try:
        yield
    except OSError as error:
        raise BookkeepingError(f"{what_failed}: {error.strerror or 'the folder could not be used'}.") from error
    except sqlite3.Error as error:
        raise BookkeepingError(f"{what_failed}: {error}.") from error
