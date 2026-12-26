"""Puts a backup back in place of the books, with CARDLOT closed (issue 138). See services/backups.py."""

from __future__ import annotations

import os
import shutil
import sqlite3
import tempfile
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import delete

from .. import audit, db_steps
from ..db import init_db, make_engine, make_session_factory, session_scope
from ..errors import BookkeepingError
from ..models import AuthToken, Invitation, PasswordLink, SupportVisit
from . import desk_people
from .backup_zip import unpack
from .backups import (
    FILES_FOLDER,
    STAMP_FORMAT,
    UNFINISHED_SUFFIX,
    BackupPlan,
    Contents,
    copy_new_files,
    count_contents,
    sqlite_path,
)

# SQLite keeps recent work next to the database in these. Left behind, they would be mixed into the restored one.
SIDE_FILES = ("-wal", "-shm")


@dataclass(frozen=True)
class Restored:
    contents: Contents
    saved_first: Path | None  # the books as they were, or None when there were none


def restore(plan: BackupPlan, backup: Path) -> Restored:
    """Check the backup, save the books as they are now, then put the backup and its files in their place. A backup
    ZIP (#256) is checked and unpacked first, never outside the backups folder."""
    if backup.suffix.lower() == ".zip":
        plan.backups_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=plan.backups_dir) as scratch:
            return _restore_database(plan, unpack(backup, Path(scratch)), backup)
    return _restore_database(plan, backup, backup)


def _restore_database(plan: BackupPlan, backup: Path, named: Path) -> Restored:
    database = sqlite_path(plan.db_url)
    contents = _check_backup(backup, database)
    database.parent.mkdir(parents=True, exist_ok=True)
    incoming = database.with_name(database.name + UNFINISHED_SUFFIX)
    try:
        saved_first = None
        desk_keys = desk_people.keys_in(database) if database.exists() else []
        if database.exists():
            _refuse_while_running(database)
            saved_first = _save_as_it_is(database, plan.backups_dir)
        shutil.copyfile(backup, incoming)
        # Files first: the books must never point to a receipt that is not there.
        if plan.files_dir is not None and (backup.parent / FILES_FOLDER).is_dir():
            copy_new_files(backup.parent / FILES_FOLDER, plan.files_dir)
        for suffix in SIDE_FILES:
            Path(f"{database}{suffix}").unlink(missing_ok=True)
        os.replace(incoming, database)
    except OSError as error:
        raise BookkeepingError(f"The backup was not restored: {error}") from error
    finally:
        incoming.unlink(missing_ok=True)
    _sign_everyone_out(plan.db_url, named, desk_keys)
    return Restored(contents, saved_first)


def _check_backup(backup: Path, database: Path) -> Contents:
    if not backup.is_file():
        raise BookkeepingError(f"There is no file {backup}.")
    if database.exists() and backup.samefile(database):
        raise BookkeepingError("That is the database in use now, not a backup.")
    try:
        with closing(sqlite3.connect(f"{backup.resolve().as_uri()}?mode=ro", uri=True)) as copy:
            damaged = copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
            db_steps.refuse_newer(copy.execute("PRAGMA user_version").fetchone()[0])
        if not damaged:
            return count_contents(backup)
    except sqlite3.Error as error:
        raise BookkeepingError(f"{backup.name} is damaged or not a CARDLOT backup. Nothing was changed.") from error
    raise BookkeepingError(f"{backup.name} is damaged. Nothing was changed.")


def _refuse_while_running(database: Path) -> None:
    """Leaving SQLite's WAL mode works only when nobody else has the database open, and the running app always does.
    It also moves the recent work into the database file, so that file alone is whole."""
    try:
        with closing(sqlite3.connect(database, timeout=1)) as connection:
            connection.execute("PRAGMA journal_mode=DELETE")
    except sqlite3.OperationalError as error:
        if error.sqlite_errorcode == sqlite3.SQLITE_BUSY:
            raise BookkeepingError(
                "CARDLOT is running. Close both of its windows (backend and frontend), then try again."
            ) from error
        raise BookkeepingError(f"The books could not be opened: {error}. Nothing was changed.") from error
    except sqlite3.DatabaseError:
        return  # the books are damaged: the very reason to restore


def _save_as_it_is(database: Path, backups_dir: Path) -> Path:
    """A plain copy, damage and all: SQLite can't copy a database it can't read."""
    backups_dir.mkdir(parents=True, exist_ok=True)
    saved = backups_dir / f"cardlot-before-restore-{datetime.now(UTC):{STAMP_FORMAT}}.db"
    shutil.copyfile(database, saved)
    for suffix in SIDE_FILES:
        side_file = Path(f"{database}{suffix}")
        if side_file.exists():
            shutil.copyfile(side_file, f"{saved}{suffix}")
    return saved


def _sign_everyone_out(db_url: str, backup: Path, desk_keys: list[desk_people.DeskKey]) -> None:
    """A backup can hold a session, password link, invitation or visit of support that ended since. It must not let
    anyone in again."""
    engine = make_engine(db_url)
    try:
        init_db(engine)  # the backup may be from before the newest columns
        with session_scope(make_session_factory(engine)) as session:
            session.execute(delete(AuthToken))
            session.execute(delete(PasswordLink))
            session.execute(delete(Invitation))
            session.execute(delete(SupportVisit))
            desk_people.keep_keys(session, desk_keys)
            audit.log(session, None, "backup.restore", detail=backup.name)
    finally:
        engine.dispose()
