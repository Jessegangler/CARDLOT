"""Numbered changes to a database that already has books in it (#445)."""

import sqlite3

import pytest
from sqlalchemy import text

from cardlot import db_steps
from cardlot.db import init_db, make_engine
from cardlot.errors import BookkeepingError
from cardlot.services import backups
from cardlot.services.restore import restore


@pytest.fixture
def database(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'cardlot.db'}")
    init_db(engine)
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE test_steps (word TEXT)"))
    yield engine
    engine.dispose()


def words(engine):
    with engine.connect() as connection:
        return [word for (word,) in connection.execute(text("SELECT word FROM test_steps"))]


def adds(word, then_fails=False):
    def step(connection):
        connection.exec_driver_sql("INSERT INTO test_steps VALUES (?)", (word,))
        if then_fails:
            raise RuntimeError("TEST step")

    return step


def test_each_step_is_done_once_and_whole(database, monkeypatch):
    monkeypatch.setattr(db_steps, "STEPS", (adds("one"), adds("half", then_fails=True)))
    with pytest.raises(RuntimeError):
        init_db(database)
    assert words(database) == ["one"]
    monkeypatch.setattr(db_steps, "STEPS", (adds("one"), adds("two")))
    init_db(database)
    init_db(database)
    assert words(database) == ["one", "two"]


def test_a_new_database_needs_none(tmp_path, monkeypatch):
    monkeypatch.setattr(db_steps, "STEPS", (adds("there is no such table yet"),))
    engine = make_engine(f"sqlite:///{tmp_path / 'new.db'}")
    init_db(engine)
    init_db(engine)
    engine.dispose()


def test_older_code_refuses_newer_books_and_a_newer_backup(database, tmp_path, monkeypatch):
    plan = backups.BackupPlan(str(database.url), None, tmp_path / "backups")
    monkeypatch.setattr(db_steps, "STEPS", (adds("one"),))
    init_db(database)
    newer = backups.back_up(plan).path
    monkeypatch.setattr(db_steps, "STEPS", ())
    with pytest.raises(BookkeepingError, match="newer version"):
        init_db(database)
    database.dispose()
    mine = tmp_path / "cardlot.db"
    with sqlite3.connect(mine) as books:
        books.execute("PRAGMA user_version = 0")
    books.close()
    with pytest.raises(BookkeepingError, match="newer version"):
        restore(plan, newer)
    assert not list((tmp_path / "backups").glob("cardlot-before-restore-*"))
