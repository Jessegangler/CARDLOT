"""Putting a backup back (issue 138). Every database and file here is made up."""

import shutil
import sqlite3
from contextlib import closing
from datetime import date

import pytest
from conftest import BANK, account_id, get_user

from cardlot import manage
from cardlot.config import Settings
from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.models import AuditLog, Card, Role, User
from cardlot.services import restore_pending, statements
from cardlot.services.backups import Contents, count_contents
from cardlot.services.chart import add_recommended_accounts
from cardlot.services.ledger import LineInput
from cardlot.services.manual_journals import create_journal

YEAR_END = date(2026, 12, 31)
RECEIPT = "receipts/test-receipt.pdf"


@pytest.fixture
def settings(tmp_path):
    """Books with one sale of $100, one card and one receipt."""
    data_dir = tmp_path / "data"
    (data_dir / "files" / "receipts").mkdir(parents=True)
    (data_dir / "files" / RECEIPT).write_bytes(b"TEST receipt")
    made = Settings(data_dir=data_dir, db_url=f"sqlite:///{data_dir / 'cardlot.db'}")
    engine = make_engine(made.db_url)
    init_db(engine)
    with session_scope(make_session_factory(engine)) as session:
        add_recommended_accounts(session)
        session.add(User(username="test-approver", role=Role.APPROVER))
    engine.dispose()
    add_sale_and_card(made, 10000, "TEST-1")
    return made


def add_sale_and_card(settings, cents, serial):
    engine = make_engine(settings.db_url)
    with session_scope(make_session_factory(engine)) as session:
        lines = [
            LineInput(account_id(session, BANK), debit_cents=cents, description="TEST"),
            LineInput(account_id(session, "4000"), credit_cents=cents, description="TEST"),
        ]
        create_journal(
            session,
            get_user(session, "test-approver"),
            entry_date=date(2026, 12, 1),
            reference="TEST",
            lines=lines,
            post_now=True,
        )
        session.add(Card(serial=serial, description="TEST card", cost_cents=500))
    engine.dispose()


def trial_balance(settings):
    engine = make_engine(settings.db_url)
    with make_session_factory(engine)() as session:
        total = statements.trial_balance(session, YEAR_END).amounts("Total")
    engine.dispose()
    return total


def database(settings):
    return settings.data_dir / "cardlot.db"


def test_restoring_brings_back_the_books_the_cards_and_the_files(settings):
    balance_before = trial_balance(settings)
    backup = manage.backup_database(settings)
    add_sale_and_card(settings, 25000, "TEST-2")
    (settings.files_dir / RECEIPT).unlink()
    assert trial_balance(settings) != balance_before

    said = manage.restore_backup(settings, backup)

    assert "1 journal entries and 1 cards" in said
    assert trial_balance(settings) == balance_before
    assert count_contents(database(settings)) == Contents(journal_entries=1, cards=1)
    assert (settings.files_dir / RECEIPT).read_bytes() == b"TEST receipt"
    (saved_first,) = settings.backups_dir.glob("cardlot-before-restore-*.db")
    assert count_contents(saved_first) == Contents(journal_entries=2, cards=2)
    engine = make_engine(settings.db_url)
    with make_session_factory(engine)() as session:
        assert session.query(AuditLog).filter_by(action="backup.restore").one().detail == backup.name


def test_a_restore_by_command_holds_ebay_and_keeps_serials_used(settings):
    backup = manage.backup_database(settings)
    add_sale_and_card(settings, 25000, "CL-000002")

    manage.restore_backup(settings, backup)

    engine = make_engine(settings.db_url)
    with make_session_factory(engine)() as session:
        assert restore_pending.ebay_on_hold(session)
        assert restore_pending.serial_floor(session) == "CL-000002"  # the highest one before the restore
        assert restore_pending.latest_note(session).compared
    engine.dispose()


def test_a_new_computer_starts_from_the_second_folder(settings, tmp_path, caplog):
    second = tmp_path / "second"
    second.mkdir()
    backup = manage.backup_database(
        Settings(data_dir=settings.data_dir, db_url=settings.db_url, second_backup_dir=second)
    )
    new_dir = tmp_path / "new-computer"
    new = Settings(data_dir=new_dir, db_url=f"sqlite:///{new_dir / 'cardlot.db'}")
    manage.restore_backup(new, second / backup.name)
    assert not [record for record in caplog.records if record.exc_info]  # no alarm about cards that weren't there
    assert trial_balance(new) == trial_balance(settings)
    assert (new.files_dir / RECEIPT).read_bytes() == b"TEST receipt"


def test_it_refuses_while_the_app_is_running(settings):
    from cardlot.api import create_app

    backup = manage.backup_database(settings)
    before = database(settings).read_bytes()
    app = create_app(settings.db_url)
    with pytest.raises(SystemExit, match="CARDLOT is running"):
        manage.restore_backup(settings, backup)
    app.state.session_factory.kw["bind"].dispose()
    assert not list(settings.backups_dir.glob("cardlot-before-restore-*"))
    assert count_contents(database(settings)).cards == 1
    assert len(database(settings).read_bytes()) == len(before)


def damaged(path):
    path.write_bytes(path.read_bytes()[:4096] + b"\xff" * 20000)


def not_a_backup(path):
    path.unlink()
    with closing(sqlite3.connect(path)) as other:
        other.execute("CREATE TABLE something_else (id INTEGER)")


@pytest.mark.parametrize("spoil", [damaged, not_a_backup, lambda path: path.unlink()])
def test_a_bad_backup_changes_nothing(settings, spoil):
    backup = manage.backup_database(settings)
    spoil(backup)
    before = database(settings).read_bytes()
    with pytest.raises(SystemExit):
        manage.restore_backup(settings, backup)
    assert database(settings).read_bytes() == before


def test_the_database_in_use_is_not_a_backup(settings):
    with pytest.raises(SystemExit, match="in use now"):
        manage.restore_backup(settings, database(settings))


def test_damaged_books_can_be_replaced(settings):
    backup = manage.backup_database(settings)
    balance = trial_balance(settings)
    database(settings).write_bytes(b"TEST: this is no longer a database" * 200)
    manage.restore_backup(settings, backup)
    assert trial_balance(settings) == balance
    (saved_first,) = settings.backups_dir.glob("cardlot-before-restore-*.db")
    assert saved_first.read_bytes().startswith(b"TEST: this is no longer")


def test_recent_work_left_beside_the_database_is_not_mixed_in(settings, tmp_path):
    """After a crash SQLite's WAL file still holds work. Copying a backup over the database by hand would mix the two."""
    backup = manage.backup_database(settings)
    crashed = tmp_path / "crashed"
    shutil.copytree(settings.data_dir, crashed, ignore=shutil.ignore_patterns("backups"))
    with closing(sqlite3.connect(database(settings))) as live:
        live.execute("PRAGMA journal_mode=WAL")
        live.execute("UPDATE cards SET cost_cents = 99900")
        live.commit()
        for name in ("cardlot.db", "cardlot.db-wal"):
            shutil.copyfile(settings.data_dir / name, crashed / name)
    after_crash = Settings(data_dir=crashed, db_url=f"sqlite:///{crashed / 'cardlot.db'}")
    manage.restore_backup(after_crash, backup)
    with closing(sqlite3.connect(crashed / "cardlot.db")) as restored:
        assert restored.execute("SELECT cost_cents FROM cards").fetchall() == [(500,)]
    (saved_first,) = after_crash.backups_dir.glob("cardlot-before-restore-*.db")
    with closing(sqlite3.connect(saved_first)) as saved:
        assert saved.execute("SELECT cost_cents FROM cards").fetchall() == [(99900,)]
