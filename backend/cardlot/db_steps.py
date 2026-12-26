"""Numbered changes to a database that already has books in it (#445), for what ``db.init_db`` can't do by itself: it
adds tables, columns and indexes, but never changes or removes one.

Every business's database remembers how many of these it had (SQLite's ``user_version``, inside the file, so a backup
remembers it too). When CARDLOT starts it does the ones that are missing, each whole or not at all. An older CARDLOT
then refuses that database, and an update that fails puts the backup from just before it back (server_updater.py).

To add one: write a function that takes the connection, and add it at the END of ``STEPS``. Never change, move or remove
one that was merged: some database had it already.
"""

from __future__ import annotations

from collections.abc import Callable

from sqlalchemy.engine import Connection, Engine

from .errors import BookkeepingError

STEPS: tuple[Callable[[Connection], None], ...] = ()
TOO_NEW = "These books are from a newer version of CARDLOT. Update CARDLOT first."


def refuse_newer(done: int) -> None:
    if done > len(STEPS):
        raise BookkeepingError(TOO_NEW)


def check(engine: Engine) -> None:
    """Before anything in the database is touched."""
    if engine.dialect.name == "sqlite":
        with engine.connect() as connection:
            refuse_newer(_done(connection))


def take(engine: Engine, brand_new: bool) -> None:
    """``brand_new``: its tables were just made the way they are now, so it needs none of them."""
    if engine.dialect.name != "sqlite":
        if STEPS:
            raise RuntimeError("The numbered steps are only made for SQLite so far.")
        return
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        # Off, or building a table again would fail on the rows that point to it. It can't change in a transaction.
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        try:
            for number in range(_done(connection) + 1, len(STEPS) + 1):
                _take_one(connection, number, only_count=brand_new)
        finally:
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")


def _take_one(connection: Connection, number: int, only_count: bool) -> None:
    connection.exec_driver_sql("BEGIN IMMEDIATE")
    try:
        if not only_count:
            STEPS[number - 1](connection)
        connection.exec_driver_sql(f"PRAGMA user_version = {number}")
        connection.exec_driver_sql("COMMIT")
    except Exception:
        connection.exec_driver_sql("ROLLBACK")
        raise


def _done(connection: Connection) -> int:
    return connection.exec_driver_sql("PRAGMA user_version").scalar_one()
