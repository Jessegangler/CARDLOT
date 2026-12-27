"""Automatic backups of the books (issue 138). Every database and file here is made up."""

import errno
import shutil
import sqlite3
import time
from contextlib import closing
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.backup_schedule import back_up_if_due
from cardlot.config import REPO_DIR, load_settings
from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import Account, AccountKind, Card, Notification, NotificationRead, Role, User
from cardlot.services import backups
from cardlot.services.backups import CHECKED_PREFIX, STAMP_FORMAT, Backup, BackupPlan, Contents


@pytest.fixture
def plan(tmp_path):
    """A database with one card, one uploaded file, and a second folder."""
    db_url = f"sqlite:///{tmp_path / 'cardlot.db'}"
    engine = make_engine(db_url)
    init_db(engine)
    with session_scope(make_session_factory(engine)) as session:
        session.add(Card(serial="TEST-1", description="TEST card", cost_cents=500))
    receipts = tmp_path / "files" / "receipts"
    receipts.mkdir(parents=True)
    (receipts / "test-receipt.pdf").write_bytes(b"TEST receipt")
    (tmp_path / "second").mkdir()
    return BackupPlan(db_url, tmp_path / "files", tmp_path / "backups", tmp_path / "second")


def sessions(plan):
    return make_session_factory(make_engine(plan.db_url))


def warnings(plan):
    with sessions(plan)() as session:
        return [notification.title for notification in session.query(Notification).order_by(Notification.id)]


def old_backup(folder, made_at):
    folder.mkdir(exist_ok=True)
    path = folder / f"{CHECKED_PREFIX}{made_at.astimezone(UTC):{STAMP_FORMAT}}.db"
    path.write_bytes(b"TEST")
    return path


def names_in(folder):
    return sorted(path.name for path in folder.rglob("*") if path.is_file())


def test_a_backup_holds_the_database_and_the_files(plan):
    backup = backups.back_up(plan)
    assert backups.good_backups(plan.backups_dir) == [backup]
    assert backups.count_contents(backup.path) == Contents(journal_entries=0, cards=1)
    assert (plan.backups_dir / "files" / "receipts" / "test-receipt.pdf").read_bytes() == b"TEST receipt"


def test_only_new_and_half_copied_files_are_copied_again(plan, monkeypatch):
    backups.back_up(plan)
    (plan.files_dir / "receipts" / "new.pdf").write_bytes(b"TEST new")
    (plan.backups_dir / "files" / "receipts" / "test-receipt.pdf").write_bytes(b"TEST")
    (plan.files_dir / "same.pdf").write_bytes(b"TEST same")
    (plan.backups_dir / "files" / "same.pdf").write_bytes(b"TEST same")
    copied = []
    copy2 = shutil.copy2
    monkeypatch.setattr(shutil, "copy2", lambda source, target: copied.append(source.name) or copy2(source, target))
    backups.back_up(plan)
    assert sorted(copied) == ["new.pdf", "test-receipt.pdf"]
    assert (plan.backups_dir / "files" / "receipts" / "test-receipt.pdf").read_bytes() == b"TEST receipt"


def test_starting_the_app_makes_a_backup(plan):
    app = create_app(plan.db_url, plan.files_dir, backups_dir=plan.backups_dir, second_backup_dir=plan.second_dir)
    with TestClient(app):
        give_up_at = time.monotonic() + 20
        while not backups.good_backups(plan.second_dir) and time.monotonic() < give_up_at:
            time.sleep(0.05)
    assert len(backups.good_backups(plan.backups_dir)) == 1
    assert len(backups.good_backups(plan.second_dir)) == 1


@pytest.mark.parametrize(("hours_old", "made"), [(23, 0), (25, 1)])
def test_a_new_one_is_made_only_after_a_day(plan, hours_old, made):
    old_backup(plan.backups_dir, datetime.now(UTC) - timedelta(hours=hours_old))
    before = len(backups.good_backups(plan.backups_dir))
    back_up_if_due(BackupPlan(plan.db_url, plan.files_dir, plan.backups_dir), sessions(plan))
    assert len(backups.good_backups(plan.backups_dir)) == before + made


def test_a_backup_dated_ahead_never_stops_the_daily_ones(plan):
    """The computer's clock was wrong for a while, so one backup says it was made next year."""
    old_backup(plan.backups_dir, datetime.now(UTC) + timedelta(days=365))
    back_up_if_due(plan, sessions(plan))
    [real] = backups.good_backups(plan.second_dir)
    assert real.made_at <= datetime.now(UTC)
    assert backups.count_contents(real.path).cards == 1
    assert not backups.is_due(plan)


def damage(path):
    data = bytearray(path.read_bytes())
    data[4096 : len(data) // 2] = b"\xff" * (len(data) // 2 - 4096)
    path.write_bytes(data)


def lose_a_card(path):
    with closing(sqlite3.connect(path)) as copy:
        copy.execute("DELETE FROM cards")
        copy.commit()


@pytest.mark.parametrize("spoil", [damage, lose_a_card])
def test_a_copy_that_fails_its_check_does_not_count(plan, monkeypatch, spoil):
    copy_database = backups._copy_database

    def spoiled_copy(source, target):
        contents = copy_database(source, target)
        spoil(target)
        return contents

    monkeypatch.setattr(backups, "_copy_database", spoiled_copy)
    with pytest.raises(BookkeepingError):
        backups.back_up(plan)
    assert names_in(plan.backups_dir) == []
    assert backups.is_due(plan)


def full_disk(*_args):
    raise OSError(errno.ENOSPC, "No space left on device")


def test_a_full_disk_leaves_no_half_written_backup(plan, monkeypatch):
    monkeypatch.setattr(shutil, "copy2", full_disk)
    with pytest.raises(BookkeepingError, match="not made: No space left on device"):
        backups.back_up(plan)
    assert names_in(plan.backups_dir) == []


def test_the_second_folder_gets_the_backup_and_the_files(plan):
    backup = backups.back_up(plan)
    backups.copy_to_second_folder(plan)
    assert names_in(plan.second_dir) == [backup.path.name, "test-receipt.pdf"]
    assert backups.count_contents(plan.second_dir / backup.path.name).cards == 1


def test_a_missing_second_folder_is_not_created_and_the_first_copy_stays(plan):
    plan.second_dir.rmdir()
    back_up_if_due(plan, sessions(plan))
    assert len(backups.good_backups(plan.backups_dir)) == 1
    assert not plan.second_dir.exists()
    with pytest.raises(BookkeepingError, match="can't be found"):
        backups.copy_to_second_folder(plan)


def test_a_full_second_folder_catches_up_later(plan, monkeypatch):
    backups.back_up(plan)
    with monkeypatch.context() as full:
        full.setattr(shutil, "copyfile", full_disk)
        with pytest.raises(BookkeepingError, match="second copy of the backup was not made: No space left"):
            backups.copy_to_second_folder(plan)
    assert names_in(plan.second_dir) == []
    back_up_if_due(plan, sessions(plan))  # an hour later: no new backup is due, but the copy still is
    assert len(backups.good_backups(plan.second_dir)) == 1


def test_one_warning_per_problem_and_a_new_one_after_it_worked(plan, monkeypatch):
    backups.back_up(plan)
    with monkeypatch.context() as broken:
        broken.setattr(backups, "is_due", lambda _plan: True)
        broken.setattr(backups, "_copy_database", full_disk)
        for _hour in range(3):
            back_up_if_due(plan, sessions(plan))
    assert warnings(plan) == ["The backup of the books failed"]

    time.sleep(1.1)  # the name of a backup holds whole seconds
    backups.back_up(plan)
    with monkeypatch.context() as broken:
        broken.setattr(backups, "is_due", lambda _plan: True)
        broken.setattr(backups, "_copy_database", full_disk)
        back_up_if_due(plan, sessions(plan))
    assert warnings(plan) == ["The backup of the books failed"] * 2


@pytest.mark.parametrize(
    ("days_old", "title"),
    [(None, "The books have never been backed up"), (3, "The books have had no backup for more than 2 days")],
)
def test_the_warning_says_how_long_it_has_been(plan, monkeypatch, days_old, title):
    if days_old:
        old_backup(plan.backups_dir, datetime.now(UTC) - timedelta(days=days_old))
    monkeypatch.setattr(backups, "_copy_database", full_disk)
    monkeypatch.setattr(backups, "copy_to_second_folder", lambda _plan: None)
    back_up_if_due(plan, sessions(plan))
    assert warnings(plan) == [title]


def test_an_unexpected_error_is_a_warning_too(plan, monkeypatch):
    def crash(_plan):
        raise RuntimeError("TEST")

    monkeypatch.setattr(backups, "back_up", crash)
    back_up_if_due(plan, sessions(plan))
    assert warnings(plan) == ["The books have never been backed up"]


def test_a_missing_second_folder_warns_once_each_time_it_goes_missing(plan):
    title = "The backups are only on this computer"
    plan.second_dir.rmdir()
    back_up_if_due(plan, sessions(plan))
    back_up_if_due(plan, sessions(plan))
    assert warnings(plan) == [title]

    plan.second_dir.mkdir()
    back_up_if_due(plan, sessions(plan))
    assert len(backups.good_backups(plan.second_dir)) == 1
    shutil.rmtree(plan.second_dir)
    back_up_if_due(plan, sessions(plan))
    assert warnings(plan) == [title] * 2


def test_an_older_database_keeps_its_notifications(tmp_path):
    """Notifications needed an account before backups had them."""
    db_url = f"sqlite:///{tmp_path / 'old.db'}"
    engine = make_engine(db_url)
    init_db(engine)
    with session_scope(make_session_factory(engine)) as session:
        account = Account(name="TEST bank", kind=AccountKind.ASSET)
        user = User(username="test-approver", role=Role.APPROVER)
        session.add_all([account, user])
        session.flush()
        notification = Notification(title="TEST line", screen="reconcile", account_id=account.id)
        session.add(notification)
        session.flush()
        session.add(NotificationRead(notification_id=notification.id, user_id=user.id))
    engine.dispose()
    with closing(sqlite3.connect(tmp_path / "old.db")) as old:
        definition = old.execute("SELECT sql FROM sqlite_master WHERE name = 'notifications'").fetchone()[0]
        required = definition.replace("account_id INTEGER", "account_id INTEGER NOT NULL")
        assert required != definition
        old.execute("PRAGMA writable_schema=ON")
        old.execute("UPDATE sqlite_master SET sql = ? WHERE name = 'notifications'", (required,))
        old.commit()

    for _start in range(2):  # the second start finds nothing left to change
        engine = make_engine(db_url)
        init_db(engine)
    with session_scope(make_session_factory(engine)) as session:
        session.add(Notification(title="TEST backup", screen="backups"))
    with make_session_factory(engine)() as session:
        titles = [notification.title for notification in session.query(Notification).order_by(Notification.id)]
        assert titles == ["TEST line", "TEST backup"]
        assert session.query(NotificationRead).count() == 1
        assert session.connection().exec_driver_sql("PRAGMA foreign_key_check").all() == []
        assert session.connection().exec_driver_sql("PRAGMA foreign_keys").scalar() == 1


def test_which_backups_are_kept():
    newest = datetime(2026, 12, 22, 20, 0).astimezone()
    daily = [Backup(None, newest - timedelta(days=days)) for days in range(500)]
    twice_today = Backup(None, newest - timedelta(hours=3))
    twice_yesterday = Backup(None, newest - timedelta(days=1, hours=3))
    everything = sorted([*daily, twice_today, twice_yesterday], key=lambda backup: backup.made_at, reverse=True)

    keep = backups.backups_to_keep(everything)

    assert set(daily[:14]) <= keep
    assert twice_today in keep and twice_yesterday not in keep
    month_ends = sorted(f"{backup.made_at:%Y-%m-%d}" for backup in keep - set(daily[:14]) - {twice_today})
    assert len(month_ends) == 12
    assert (month_ends[0], month_ends[-1]) == ("2025-12-31", "2026-11-30")


def test_the_clean_up_deletes_only_its_own_old_backups(plan):
    now = datetime.now(UTC)
    for days in range(1, 500):
        old_backup(plan.backups_dir, now - timedelta(days=days))
    others = ["cardlot-20250101-080000.db", "cardlot-checked-20250101-080000 (1).db", "notes.txt"]
    for name in others:
        (plan.backups_dir / name).write_bytes(b"TEST")
    newest = backups.back_up(plan)
    left = backups.good_backups(plan.backups_dir)
    assert left[0] == newest
    assert len(left) <= backups.DAYS_KEPT + backups.MONTH_ENDS_KEPT
    assert set(others) <= set(names_in(plan.backups_dir))


def test_a_card_saved_during_the_backup_does_not_fail_it(plan, monkeypatch):
    """The counts and the copy come from the same moment."""
    count = backups._count
    engine = make_engine(plan.db_url)

    def count_then_save_a_card(connection):
        monkeypatch.setattr(backups, "_count", count)
        contents = count(connection)
        with session_scope(make_session_factory(engine)) as session:
            session.add(Card(serial="TEST-2", description="TEST card", cost_cents=700))
        return contents

    monkeypatch.setattr(backups, "_count", count_then_save_a_card)
    backup = backups.back_up(plan)
    assert backups.count_contents(backup.path).cards == 1
    assert backups.count_contents(backups.sqlite_path(plan.db_url)).cards == 2


@pytest.mark.parametrize("inside", ["repo", "data"])
def test_the_second_folder_must_be_somewhere_else(tmp_path, monkeypatch, inside):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    folder = {"repo": REPO_DIR / "my-backups", "data": tmp_path / "backups"}[inside]
    monkeypatch.setenv("CARDLOT_BACKUP_DIR", str(folder))
    with pytest.raises(ValueError, match="must be outside"):
        load_settings()


def test_the_second_folder_comes_from_its_setting(tmp_path, monkeypatch):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CARDLOT_BACKUP_DIR", str(tmp_path / "synced"))
    assert load_settings().second_backup_dir == tmp_path / "synced"
    monkeypatch.setenv("CARDLOT_BACKUP_DIR", " ")
    assert load_settings().second_backup_dir is None


def test_the_way_back_of_an_update_outlives_the_clean_up(plan):
    made = backups.back_up(plan).path
    kept = backups.keep_until_next_update(made)
    assert [each.path for each in backups.good_backups(plan.backups_dir)] == [made]  # the clean-up never sees it
    made.unlink()
    newer = backups.back_up(plan).path
    assert backups.count_contents(kept) == backups.count_contents(newer)
    assert backups.keep_until_next_update(newer) == kept and kept.samefile(newer)
