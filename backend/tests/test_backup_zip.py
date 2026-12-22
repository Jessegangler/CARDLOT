"""One backup file with everything (#256). Every database and file here is made up."""

import json
import sqlite3
import zipfile
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import AuthToken, Card, Role, User
from cardlot.services import backup_zip
from cardlot.services.backups import BackupPlan
from cardlot.services.restore import restore


@pytest.fixture
def plan(tmp_path):
    """A database with one card, one uploaded receipt, and a second folder."""
    db_url = f"sqlite:///{tmp_path / 'cardlot.db'}"
    init_db(make_engine(db_url))
    with session_scope(make_session_factory(make_engine(db_url))) as session:
        session.add(Card(serial="TEST-1", description="TEST card", cost_cents=500))
    receipts = tmp_path / "files" / "receipts"
    receipts.mkdir(parents=True)
    (receipts / "test-receipt.pdf").write_bytes(b"TEST receipt")
    (tmp_path / "second").mkdir()
    return BackupPlan(db_url, tmp_path / "files", tmp_path / "backups", tmp_path / "second")


def add_secrets(plan):
    with session_scope(make_session_factory(make_engine(plan.db_url))) as session:
        user = User(username="test-partner", password_hash="TEST-hash", role=Role.PARTNER)
        session.add(user)
        session.flush()
        expires = datetime.now(UTC) + timedelta(days=1)
        session.add(AuthToken(token_hash="TEST-token-hash", user_id=user.id, expires_at=expires))
    photos = plan.files_dir / "card_photos"
    photos.mkdir(parents=True)
    (photos / "TEST front.jpg").write_bytes(b"\xff\xd8\xffTEST photo")


def test_the_zip_holds_the_whole_database_and_every_file_but_no_sign_in(plan):
    add_secrets(plan)
    made = backup_zip.make_zip(plan)
    assert made.path.name.startswith("CARDLOT-backup-") and made.path.suffix == ".zip"
    assert (made.cards, made.files) == (1, 2)
    with zipfile.ZipFile(made.path) as archive:
        names = sorted(archive.namelist())
        manifest = json.loads(archive.read("CARDLOT-backup.json"))
        archive.extract("cardlot.db", plan.backups_dir / "look")
    assert names == [
        "CARDLOT-backup.json",
        "cardlot.db",
        "files/card_photos/TEST front.jpg",
        "files/receipts/test-receipt.pdf",
    ]
    assert (manifest["cards"], manifest["files"]) == (1, 2) and manifest["cardlot_version"]
    with closing(sqlite3.connect(plan.backups_dir / "look" / "cardlot.db")) as copy:
        assert copy.execute("SELECT COUNT(*) FROM auth_tokens").fetchone() == (0,)
        assert copy.execute("SELECT username FROM users").fetchall() == [("test-partner",)]
    assert b"TEST-token-hash" not in (plan.backups_dir / "look" / "cardlot.db").read_bytes()


def test_the_zip_restores_on_a_new_pc_with_every_file_byte_for_byte(plan, tmp_path_factory):
    add_secrets(plan)
    made = backup_zip.make_zip(plan)
    new_pc = tmp_path_factory.mktemp("TEST new PC")
    fresh = BackupPlan(f"sqlite:///{new_pc / 'cardlot.db'}", new_pc / "files", new_pc / "backups")
    restored = restore(fresh, made.path)
    assert (restored.contents.cards, restored.saved_first) == (1, None)
    with session_scope(make_session_factory(make_engine(fresh.db_url))) as session:
        assert [card.serial for card in session.query(Card)] == ["TEST-1"]
    for original in plan.files_dir.rglob("*"):
        if original.is_file():
            assert (fresh.files_dir / original.relative_to(plan.files_dir)).read_bytes() == original.read_bytes()


def test_a_zip_that_reaches_outside_the_folder_is_refused(plan, tmp_path):
    evil = tmp_path / "CARDLOT-backup-2026-12-22-080000.zip"
    with zipfile.ZipFile(evil, "w") as archive:
        archive.writestr("CARDLOT-backup.json", json.dumps({"cards": 0, "journal_entries": 0, "files": 1}))
        archive.writestr("../TEST outside.txt", "TEST")
    with pytest.raises(BookkeepingError, match="isn't allowed"):
        backup_zip.unpack(evil, tmp_path / "into")
    assert not (tmp_path / "TEST outside.txt").exists()


def test_only_the_newest_three_are_kept_and_go_to_the_second_folder(plan):
    for stamp in ("2026-12-01-080000", "2026-12-02-080000", "2026-12-03-080000", "2026-12-04-080000"):
        (plan.backups_dir).mkdir(exist_ok=True)
        (plan.backups_dir / f"CARDLOT-backup-{stamp}.zip").write_bytes(b"TEST old")
    (plan.backups_dir / "CARDLOT-backup-mine (1).zip").write_bytes(b"TEST someone's own")
    made = backup_zip.make_zip(plan)
    assert [path.name for path in backup_zip.zips(plan.backups_dir)][0] == made.path.name
    assert len(backup_zip.zips(plan.backups_dir)) == 3
    assert (plan.backups_dir / "CARDLOT-backup-mine (1).zip").exists()  # never touched: CARDLOT didn't make it
    copied = backup_zip.copy_zip(made, plan.second_dir)
    assert copied.read_bytes() == made.path.read_bytes()


def test_a_damaged_zip_is_not_a_backup(plan, tmp_path):
    made = backup_zip.make_zip(replace(plan))
    broken = tmp_path / made.path.name
    broken.write_bytes(made.path.read_bytes()[:200])
    with pytest.raises(BookkeepingError, match="damaged"):
        backup_zip.check_zip(broken)
