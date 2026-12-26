"""Deletes the folders of a business that was never finished (``cardlot-throw-away@<number>``, scripts/server/).

    python -m cardlot.front_desk.throw_away <number>

The front desk can only start this, and what may go is decided here, from the business's own database: once somebody
has come in there it is never deleted this way, whatever the list at the front desk says.
"""

from __future__ import annotations

import shutil
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

DATA, KEYS = Path("/var/lib/cardlot"), Path("/var/lib/cardlot-key")


def throw_away(number: int, data: Path = DATA, keys: Path = KEYS) -> None:
    database = data / str(number) / "cardlot.db"
    if database.exists() and _somebody_came_in(database):
        raise SystemExit(f"Business {number} is in use, so nothing was deleted.")
    for folder in (data / str(number), keys / str(number)):
        if folder.exists():
            shutil.rmtree(folder)


def _somebody_came_in(database: Path) -> bool:
    try:
        with closing(sqlite3.connect(database)) as books:
            if books.execute("SELECT 1 FROM sqlite_master WHERE name = 'users'").fetchone() is None:
                return False  # it stopped before the first table
            came_in = "SELECT 1 FROM users WHERE password_hash != '' UNION SELECT 1 FROM audit_log WHERE action = ?"
            return books.execute(came_in, ("user.sign_in",)).fetchone() is not None
    except sqlite3.Error:
        return True  # it can't be read, so nobody can say that it is empty


if __name__ == "__main__":
    throw_away(int(sys.argv[1]))
