"""One file with everything (#256): "Save a backup now" makes CARDLOT-backup-<date-time>.zip, holding the whole
database and every file CARDLOT keeps (the whole files folder, so anything added there later is in it by itself).

Inside is a short list, CARDLOT-backup.json: when it was made, the version of CARDLOT, and how many cards, journal
entries and files. The finished ZIP is checked against it before it counts as a backup. The signed-in sessions
(auth_tokens) are left out; keys for the bank, eBay, Whatnot and YouTube are never in the data at all. The daily
backups stay as they are.
"""

from __future__ import annotations

import json
import shutil
import sqlite3
import tempfile
import time
import zipfile
from collections.abc import Collection
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath

from .. import __version__
from ..errors import BookkeepingError
from .backups import FILES_FOLDER, UNFINISHED_SUFFIX, BackupPlan, _copy_database, sqlite_path

ZIP_PREFIX = "CARDLOT-backup-"
ZIP_STAMP = "%Y-%m-%d-%H%M%S"
MANIFEST = "CARDLOT-backup.json"
DATABASE_IN_ZIP = "cardlot.db"
FILES_IN_ZIP = FILES_FOLDER  # unpacked, it sits next to the database, as in a daily backup
ZIPS_KEPT = 3
MAX_UNPACKED_BYTES = 20 * 1024**3  # a file claiming more is refused before anything is unpacked
# Signed-in sessions and links that let someone in, because a stolen file must not sign anyone in, and who tried to
# sign in from where.
LEFT_OUT_TABLES = ("auth_tokens", "password_links", "invitations", "sign_in_tries", "ebay_sign_ins", "support_visits")


@dataclass(frozen=True)
class ZipBackup:
    path: Path
    size_bytes: int
    cards: int
    journal_entries: int
    files: int


def make_zip(plan: BackupPlan, keep: Collection[Path] = ()) -> ZipBackup:
    """Make the ZIP in the backups folder, check it, and keep the newest three. ``keep`` are backups a restore
    or its Undo still needs: they stay however old they are."""
    database = sqlite_path(plan.db_url)
    made_at = datetime.now(UTC)
    target = plan.backups_dir / f"{ZIP_PREFIX}{made_at.astimezone():{ZIP_STAMP}}.zip"
    while target.exists():  # two in one second (a backup, then the copy made before a restore): never overwrite
        time.sleep(0.2)
        made_at = datetime.now(UTC)
        target = plan.backups_dir / f"{ZIP_PREFIX}{made_at.astimezone():{ZIP_STAMP}}.zip"
    unfinished = target.with_name(target.name + UNFINISHED_SUFFIX)
    try:
        plan.backups_dir.mkdir(parents=True, exist_ok=True)
        files = _files(plan.files_dir)
        with tempfile.TemporaryDirectory() as scratch:
            copy = Path(scratch) / DATABASE_IN_ZIP
            contents = _copy_database(database, copy)
            with closing(sqlite3.connect(copy)) as connection:
                for table in LEFT_OUT_TABLES:
                    connection.execute(f"DELETE FROM {table}")  # noqa: S608 - a fixed name from the list above
                connection.commit()
                connection.execute("VACUUM")  # so nothing deleted can be read back out of the file
            manifest = {
                "made_at": made_at.isoformat(),
                "cardlot_version": __version__,
                "cards": contents.cards,
                "journal_entries": contents.journal_entries,
                "files": len(files),
            }
            with zipfile.ZipFile(unfinished, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr(MANIFEST, json.dumps(manifest, indent=2))
                archive.write(copy, DATABASE_IN_ZIP)
                for path, name in files:
                    archive.write(path, f"{FILES_IN_ZIP}/{name}")
        check_zip(unfinished)
        unfinished.replace(target)
    except (OSError, sqlite3.Error, zipfile.BadZipFile) as error:
        try:
            unfinished.unlink(missing_ok=True)
        except OSError:
            pass  # the folder itself is what failed
        raise BookkeepingError(f"The backup file was not made: {error}") from error
    _keep_newest(plan.backups_dir, keep)
    return ZipBackup(target, target.stat().st_size, contents.cards, contents.journal_entries, len(files))


def copy_zip(backup: ZipBackup, folder: Path) -> Path:
    """Put the ZIP in the second folder too, and keep the newest three there."""
    if not folder.is_dir():
        raise BookkeepingError(f"The second backup folder can't be found: {folder}")
    target = folder / backup.path.name
    unfinished = target.with_name(target.name + UNFINISHED_SUFFIX)
    try:
        shutil.copyfile(backup.path, unfinished)
        check_zip(unfinished)
        unfinished.replace(target)
    except OSError as error:
        unfinished.unlink(missing_ok=True)
        raise BookkeepingError(f"The backup file was not copied to {folder}: {error}") from error
    _keep_newest(folder)
    return target


def zips(folder: Path) -> list[Path]:
    """The backup ZIPs in the folder, newest first. Only files CARDLOT named itself."""
    found = []
    for path in folder.glob(f"{ZIP_PREFIX}*.zip"):
        try:
            datetime.strptime(path.stem.removeprefix(ZIP_PREFIX), ZIP_STAMP)
        except ValueError:
            continue  # someone's own copy, such as "... (1).zip"
        found.append(path)
    return sorted(found, reverse=True)


def check_zip(path: Path) -> dict:
    """Open the ZIP, read its list, and check the database and the files in it against that list."""
    try:
        with zipfile.ZipFile(path) as archive:
            if archive.testzip() is not None:
                raise BookkeepingError(f"{path.name} is damaged.")
            names = archive.namelist()
            for name in names:
                safe_name(name)
            if sum(info.file_size for info in archive.infolist()) > MAX_UNPACKED_BYTES:
                raise BookkeepingError(f"{path.name} would unpack to more than 20 GB. It isn't a CARDLOT backup.")
            manifest = json.loads(archive.read(MANIFEST))
            files = [name for name in names if name.startswith(f"{FILES_IN_ZIP}/") and not name.endswith("/")]
            if len(files) != manifest["files"]:
                raise BookkeepingError(f"{path.name} doesn't hold every file. It isn't a good backup.")
            with tempfile.TemporaryDirectory() as scratch:
                database = Path(archive.extract(DATABASE_IN_ZIP, scratch))
                with closing(sqlite3.connect(database)) as connection:
                    if connection.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                        raise BookkeepingError(f"The database in {path.name} is damaged.")
                    cards = connection.execute("SELECT COUNT(*) FROM cards").fetchone()[0]
                    entries = connection.execute("SELECT COUNT(*) FROM journal_entries").fetchone()[0]
    except (KeyError, ValueError, zipfile.BadZipFile, sqlite3.Error) as error:
        raise BookkeepingError(f"{path.name} is damaged or not a CARDLOT backup.") from error
    if (cards, entries) != (manifest["cards"], manifest["journal_entries"]):
        raise BookkeepingError(f"{path.name} doesn't hold every card and journal entry. It isn't a good backup.")
    return manifest


def unpack(path: Path, into: Path) -> Path:
    """Unpack a checked ZIP into ``into``: the database and a files folder. Returns the database. Nothing is ever
    written outside ``into``, whatever a name in the ZIP says."""
    check_zip(path)
    into = into.resolve()
    with zipfile.ZipFile(path) as archive:
        for info in archive.infolist():
            if info.is_dir():
                continue
            target = (into / safe_name(info.filename)).resolve()
            if not target.is_relative_to(into):
                raise BookkeepingError(f"{path.name} tries to write outside the data folder. Nothing was changed.")
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, target.open("wb") as copy:
                shutil.copyfileobj(source, copy)
    return into / DATABASE_IN_ZIP


def safe_name(name: str) -> PurePosixPath:
    """A name inside the ZIP, refused if it could reach outside the folder it's unpacked in."""
    path = PurePosixPath(name.replace("\\", "/"))
    if path.is_absolute() or ".." in path.parts or (path.parts and ":" in path.parts[0]):
        raise BookkeepingError(f"The backup holds a file named {name!r}, which isn't allowed. Nothing was changed.")
    return path


def _files(files_dir: Path | None) -> list[tuple[Path, str]]:
    if files_dir is None or not files_dir.is_dir():
        return []
    return sorted(
        (path, path.relative_to(files_dir).as_posix())
        for path in files_dir.rglob("*")
        if path.is_file() and not path.name.endswith(UNFINISHED_SUFFIX)
    )


def _keep_newest(folder: Path, keep: Collection[Path] = ()) -> None:
    kept = {path.resolve() for path in keep}
    for old in zips(folder)[ZIPS_KEPT:]:
        if old.resolve() not in kept:
            old.unlink(missing_ok=True)
