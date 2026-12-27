"""The list of businesses on this server, and making a new one.

A small SQLite file of its own, read with the standard library only: the updater reads it too, while the packages
CARDLOT needs are being replaced.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Iterator, Mapping
from contextlib import closing, contextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Protocol

from ..errors import BookkeepingError

DESK_DIR = Path("/var/lib/cardlot-desk")
LIST_FILE = "front-desk.db"
MAKING, OPEN, CLOSING = "making", "open", "closing"
WAIT_SECONDS = 30
LONGEST_NAME = 120
# A number is never used again, so nothing left of a business can turn up at a later one.
TABLE = """CREATE TABLE IF NOT EXISTS businesses (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    state TEXT NOT NULL,
    made_at TEXT NOT NULL,
    delete_on TEXT
)"""
# The ones that are cut off from eBay (#444).
EBAY_OFF_TABLE = "CREATE TABLE IF NOT EXISTS ebay_off (number INTEGER PRIMARY KEY)"


class DeskProblem(BookkeepingError):
    """Something can't be done. The message is for the person."""


@dataclass(frozen=True)
class Business:
    number: int
    name: str
    state: str
    delete_on: date | None = None  # while its account closes (closing.py): it can be read, but not changed
    made_at: str = field(default="", compare=False)


class Server(Protocol):
    """What the front desk needs of the machine it runs on."""

    def open(self, number: int) -> None:
        """Opens the business and waits until it answers. The first time, its folder and database are made."""
        ...

    def close(self, number: int) -> None: ...

    def ask(self, number: int, what: str, details: Mapping[str, Any]) -> dict:
        """Asks a business one of the things in routes/front_desk.py. A refusal is a ``BookkeepingError``."""
        ...

    def throw_away(self, number: int) -> None:
        """Deletes everything of a business that never opened for anyone, or whose account is closed."""
        ...


class Businesses:
    def __init__(self, desk_dir: Path = DESK_DIR) -> None:
        self._file = desk_dir / LIST_FILE

    @contextmanager
    def _list(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self._file, timeout=WAIT_SECONDS)) as connection, connection:
            connection.execute(TABLE)
            if "delete_on" not in {column[1] for column in connection.execute("PRAGMA table_info(businesses)")}:
                connection.execute("ALTER TABLE businesses ADD COLUMN delete_on TEXT")  # a list from before #587
            connection.execute(EBAY_OFF_TABLE)
            yield connection

    def all(self) -> list[Business]:
        """Also the ones still being made."""
        with self._list() as connection:
            rows = connection.execute(
                "SELECT number, name, state, delete_on, made_at FROM businesses ORDER BY number"
            ).fetchall()
        return [
            Business(number, name, state, date.fromisoformat(delete_on) if delete_on else None, made_at)
            for number, name, state, delete_on, made_at in rows
        ]

    def open_ones(self) -> list[Business]:
        """The ones people can come in at, so also those whose account closes."""
        return [business for business in self.all() if business.state != MAKING]

    def close_account(self, number: int, delete_on: date) -> None:
        with self._list() as connection:
            values = (CLOSING, delete_on.isoformat(), number)
            connection.execute("UPDATE businesses SET state = ?, delete_on = ? WHERE number = ?", values)

    def keep_account(self, number: int) -> None:
        with self._list() as connection:
            connection.execute("UPDATE businesses SET state = ?, delete_on = NULL WHERE number = ?", (OPEN, number))

    def to_delete(self, today: date) -> list[Business]:
        return [each for each in self.all() if each.delete_on is not None and each.delete_on <= today]

    def delete_closed(self, server: Server, number: int) -> None:
        self._throw_away(server, number, CLOSING)

    def make(self, server: Server, name: str, welcome: Callable[[Business], None]) -> Business:
        """A new business in one step: its folder and database, and ``welcome``, which gives it its first owner.
        Whatever stops it halfway, nothing stays behind and it can be done again."""
        name = " ".join(name.split())
        if not name or len(name) > LONGEST_NAME:
            raise DeskProblem(f"A business needs a name of at most {LONGEST_NAME} characters.")
        with self._list() as connection:
            made_at = datetime.now(UTC).isoformat(timespec="seconds")
            row = connection.execute(
                "INSERT INTO businesses (name, state, made_at) VALUES (?, ?, ?)", (name, MAKING, made_at)
            )
            number = row.lastrowid
        try:
            server.open(number)
            welcome(Business(number, name, MAKING))
            with self._list() as connection:
                opened = connection.execute("UPDATE businesses SET state = ? WHERE number = ?", (OPEN, number))
            if opened.rowcount != 1:  # the front desk started again meanwhile, and cleaned this one up as half made
                raise DeskProblem("The front desk started again meanwhile. Try again.")
        except BaseException:  # also Ctrl+C
            self._throw_away(server, number)
            raise
        return Business(number, name, OPEN)

    def rename(self, number: int, name: str) -> None:
        """The owner may have changed it, in the business's own settings."""
        with self._list() as connection:
            connection.execute("UPDATE businesses SET name = ? WHERE number = ? AND name != ?", (name, number, name))

    def without_ebay(self) -> set[int]:
        with self._list() as connection:
            return {number for (number,) in connection.execute("SELECT number FROM ebay_off")}

    def switch_ebay(self, number: int, off: bool) -> None:
        change = "INSERT OR IGNORE INTO ebay_off VALUES (?)" if off else "DELETE FROM ebay_off WHERE number = ?"
        with self._list() as connection:
            connection.execute(change, (number,))

    def clean_up(self, server: Server) -> None:
        """What was left half made when the server itself stopped halfway."""
        for business in self.all():
            if business.state == MAKING:
                self._throw_away(server, business.number)

    def _throw_away(self, server: Server, number: int, state: str = MAKING) -> None:
        """The number goes off the list last: if deleting fails, the next clean-up tries again."""
        server.close(number)
        server.throw_away(number)
        with self._list() as connection:
            connection.execute("DELETE FROM businesses WHERE number = ? AND state = ?", (number, state))
