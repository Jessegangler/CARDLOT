"""Step 1 and 2 of restoring from the screen (#263): check a backup without changing anything, and say what's in it
next to what's here now, and what would be lost. The restore itself is still services/restore.py."""

from __future__ import annotations

import json
import sqlite3
import tempfile
import zipfile
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

from .. import __version__, db_steps
from ..errors import BookkeepingError
from .backup_zip import DATABASE_IN_ZIP, FILES_IN_ZIP, MANIFEST, check_zip

COUNTED = {  # table: (one, more)
    "cards": ("card", "cards"),
    "journal_entries": ("entry", "entries"),
    "whatnot_shows": ("Whatnot show", "Whatnot shows"),
    "card_shows": ("card show", "card shows"),
    "card_photos": ("photo", "photos"),
    "receipts": ("receipt", "receipts"),
    "documents": ("document", "documents"),
}


@dataclass(frozen=True)
class Snapshot:
    """What a database holds. ``made_at`` and ``cardlot_version`` only for a backup ZIP, which says them."""

    counts: dict[str, int]
    last_entry_date: str | None
    made_at: str | None = None
    cardlot_version: str | None = None
    files: int | None = None  # files in a ZIP; None for a database file alone, which has none


@dataclass(frozen=True)
class Checked:
    backup: Snapshot
    now: Snapshot
    lost: list[str]  # in plain words, such as "42 cards and 18 entries were added after this backup."
    notes: list[str]


def check(backup: Path, database: Path) -> Checked:
    """Check a backup ZIP or database file, and compare it with the database in use. Changes nothing."""
    with tempfile.TemporaryDirectory() as scratch:
        snapshot = _backup_snapshot(backup, Path(scratch))
    now = snapshot_of(database) if database.exists() else Snapshot({table: 0 for table in COUNTED}, None)
    notes = []
    if snapshot.files is None:
        notes.append("This is a database file alone: it has no photos, receipts or documents. Those already here stay.")
    notes.append("Everyone signs in again afterwards, with the password they had when the backup was made.")
    return Checked(snapshot, now, what_is_lost(snapshot, now), notes)


def snapshot_of(database: Path) -> Snapshot:
    try:
        with closing(sqlite3.connect(f"{database.resolve().as_uri()}?mode=ro", uri=True)) as connection:
            if connection.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise BookkeepingError(f"{database.name} is damaged. Nothing was changed.")
            db_steps.refuse_newer(connection.execute("PRAGMA user_version").fetchone()[0])
            tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            if "cards" not in tables or "journal_entries" not in tables:
                raise BookkeepingError(f"{database.name} isn't a CARDLOT backup. Nothing was changed.")
            counts = {
                table: connection.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0] if table in tables else 0
                for table in COUNTED
            }
            last = connection.execute("SELECT MAX(entry_date) FROM journal_entries").fetchone()[0]
    except sqlite3.Error as error:
        raise BookkeepingError(f"{database.name} is damaged or not a CARDLOT backup. Nothing was changed.") from error
    return Snapshot(counts, str(last) if last else None)


def what_is_lost(backup: Snapshot, now: Snapshot) -> list[str]:
    added = []
    for table, (one, more) in COUNTED.items():
        extra = now.counts[table] - backup.counts[table]
        if extra > 0:
            added.append(f"{extra} {one if extra == 1 else more}")
    if not added:
        return []
    listed = added[0] if len(added) == 1 else ", ".join(added[:-1]) + " and " + added[-1]
    verb = "was" if len(added) == 1 and added[0].startswith("1 ") else "were"
    return [f"{listed} {verb} added after this backup. Restoring takes them away."]


def _backup_snapshot(backup: Path, scratch: Path) -> Snapshot:
    if not backup.is_file():
        raise BookkeepingError(f"There is no file {backup.name}.")
    if backup.suffix.lower() != ".zip":
        return snapshot_of(backup)
    manifest = check_zip(backup)
    _refuse_newer(manifest.get("cardlot_version"))
    with zipfile.ZipFile(backup) as archive:
        database = Path(archive.extract(DATABASE_IN_ZIP, scratch))
        files = sum(1 for name in archive.namelist() if name.startswith(f"{FILES_IN_ZIP}/") and not name.endswith("/"))
        made = json.loads(archive.read(MANIFEST))
    inside = snapshot_of(database)
    return Snapshot(inside.counts, inside.last_entry_date, made.get("made_at"), made.get("cardlot_version"), files)


def _refuse_newer(version: str | None) -> None:
    if version and _parts(version) > _parts(__version__):
        raise BookkeepingError(
            f"This backup was made by a newer CARDLOT ({version}) than this one ({__version__}). Update CARDLOT first."
        )


def _parts(version: str) -> tuple[int, ...]:
    return tuple(int(part) if part.isdigit() else 0 for part in version.split("."))
