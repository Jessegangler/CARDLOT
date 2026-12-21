"""Copies of the live database, saved in the backups folder."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from ..errors import BookkeepingError

SQLITE_URL_PREFIX = "sqlite:///"


def save_backup(db_url: str, backups_dir: Path) -> Path:
    """Copy the SQLite database with SQLite's own backup API, so a copy taken mid-write is still whole."""
    if not db_url.startswith(SQLITE_URL_PREFIX):
        raise BookkeepingError("backup works for the SQLite database; back up PostgreSQL with pg_dump.")
    source_path = db_url.removeprefix(SQLITE_URL_PREFIX)
    backups_dir.mkdir(parents=True, exist_ok=True)
    target = backups_dir / f"cardlot-{datetime.now(UTC):%Y%m%d-%H%M%S}.db"
    with closing(sqlite3.connect(source_path)) as source, closing(sqlite3.connect(target)) as copy:
        source.backup(copy)
    return target
