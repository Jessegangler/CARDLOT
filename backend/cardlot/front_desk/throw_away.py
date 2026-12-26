"""Deletes the folders of a business that was never finished, or whose owner closed the account
(``cardlot-throw-away@<number>``, scripts/server/).

    python -m cardlot.front_desk.throw_away <number>

The front desk can only start this, and what may go is decided here, from the business's own database: once somebody
has come in there it is only deleted once its owner closed the account and the day for it has come, whatever the list at
the front desk says.
"""

from __future__ import annotations

import shutil
import sqlite3
import sys
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

DATA, KEYS = Path("/var/lib/cardlot"), Path("/var/lib/cardlot-key")


def throw_away(number: int, data: Path = DATA, keys: Path = KEYS) -> None:
    database = data / str(number) / "cardlot.db"
    if database.exists() and _somebody_came_in(database) and not _is_closed(database):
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


def _is_closed(database: Path) -> bool:
    """Its owner closed the account (services/account_closing.py), and the days to change their mind are over."""
    try:
        with closing(sqlite3.connect(database)) as books:
            [delete_on] = books.execute("SELECT max(delete_on) FROM account_closing").fetchone()
    except sqlite3.Error:
        return False
    return delete_on is not None and delete_on <= datetime.now(UTC).date().isoformat()


if __name__ == "__main__":
    throw_away(int(sys.argv[1]))
