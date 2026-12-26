"""A daily copy of the desk's own small database: the businesses, and who signs in. Without it nobody gets in, however
well the businesses' own backups are kept. The key of the second steps is not in it, as with a business."""

from __future__ import annotations

import logging
import sqlite3
import threading
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from .businesses import LIST_FILE

FOLDER = "backups"
KEPT = 14
LOOK_EVERY_SECONDS = 3600

logger = logging.getLogger("uvicorn.error")


def back_up(desk_dir: Path) -> Path:
    """Today's, unless it is there."""
    folder = desk_dir / FOLDER
    folder.mkdir(mode=0o700, exist_ok=True)
    todays = folder / f"front-desk-{datetime.now(UTC):%Y-%m-%d}.db"
    if todays.exists():
        return todays
    started = todays.with_suffix(".new")
    started.unlink(missing_ok=True)
    with closing(sqlite3.connect(desk_dir / LIST_FILE)) as books, closing(sqlite3.connect(started)) as copy:
        books.backup(copy)
    started.replace(todays)  # so a half copy is never taken for a whole one
    for old in sorted(folder.glob("front-desk-*.db"))[:-KEPT]:
        old.unlink()
    return todays


def keep_backed_up(desk_dir: Path, stop: threading.Event) -> None:
    while True:
        try:
            back_up(desk_dir)
        except (OSError, sqlite3.Error):
            logger.exception("The front desk's list could not be backed up.")
        if stop.wait(LOOK_EVERY_SECONDS):
            return
