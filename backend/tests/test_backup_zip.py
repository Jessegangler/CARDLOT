"""One backup file with everything (#256). Every database and file here is made up."""

import json
import re
import sqlite3
import zipfile
from contextlib import closing
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import JSON, Boolean, Date, DateTime, Enum, Integer, String, update

import cardlot
from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import (
    AuditLog,
    AuthToken,
    Base,
    Card,
    Channel,
    ChannelColumn,
    EbaySignIn,
    Invitation,
    PasswordLink,
    Role,
    SignInTry,
    SupportVisit,
    User,
)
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
        assert copy.execute("SELECT COUNT(*) FROM sign_in_tries").fetchone() == (0,)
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


# Everything CARDLOT tracks, now and later: a new table or a new kind of file is looked at by itself.


def sample(column):
    """A made-up value for one column. Every number is 1, so each link points at the one row of the other table."""
    kind = column.type
    if isinstance(kind, ChannelColumn):
        return Channel.EBAY
    if isinstance(kind, Enum):  # before String: an Enum is one too
        return next(iter(kind.enum_class))
    for types, value in (
        (Boolean, True),
        (Integer, 1),
        (DateTime, datetime(2026, 12, 1, 12, tzinfo=UTC)),
        (Date, date(2026, 12, 1)),
        (JSON, ["TEST"]),
        (String, f"TEST {column.name}"),
    ):
        if isinstance(kind, types):
            return value
    raise AssertionError(f"{column} has a type without a made-up value: add one here.")


def rows_of_every_table(db_url):
    with closing(sqlite3.connect(db_url.removeprefix("sqlite:///"))) as books:
        return {name: books.execute(f'SELECT * FROM "{name}"').fetchall() for name in Base.metadata.tables}


def test_every_row_of_every_table_comes_back_except_open_sign_ins(tmp_path):
    old_pc = BackupPlan(f"sqlite:///{tmp_path / 'old.db'}", tmp_path / "old files", tmp_path / "old backups")
    engine = make_engine(old_pc.db_url)
    init_db(engine)
    with engine.connect() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")  # some tables point at each other
        for table in Base.metadata.tables.values():
            connection.execute(table.delete())  # some start with rows in them, such as the show jobs
            connection.execute(table.insert().values({column.name: sample(column) for column in table.columns}))
        connection.execute(update(User).values(desk_key=None))  # who gets in never comes from a backup (#443)
        connection.commit()
    engine.dispose()
    before = rows_of_every_table(old_pc.db_url)
    assert all(before.values())

    new_pc = BackupPlan(f"sqlite:///{tmp_path / 'new.db'}", tmp_path / "new files", tmp_path / "new backups")
    fresh_install = make_engine(new_pc.db_url)
    init_db(fresh_install)  # started once already, so those tables have their first rows here too
    fresh_install.dispose()
    restore(new_pc, backup_zip.make_zip(old_pc).path)
    after = rows_of_every_table(new_pc.db_url)
    for left_out in (AuthToken, PasswordLink, Invitation, SignInTry, EbaySignIn, SupportVisit):
        assert after.pop(left_out.__tablename__) == []
        del before[left_out.__tablename__]
    del after[AuditLog.__tablename__][1:]  # the restore itself is noted there
    assert after == before


# Which code writes files, and where to. What people add must be under files_dir, or no backup has it.
WRITES_FILES = {
    "services/business_logo.py": "files_dir",
    "services/card_photos.py": "files_dir",
    "services/closed_ebay_accounts.py": "files_dir",
    "services/documents.py": "files_dir",
    "services/person_data.py": "files_dir",
    "services/profile_pictures.py": "files_dir",
    "services/receipts.py": "files_dir",
    "services/uploads.py": "files_dir",
    "services/backups.py": "the backups themselves",
    "services/backup_zip.py": "the backups themselves",
    "services/backup_places.py": "where the second copy goes, kept with the backups",
    "services/restore.py": "putting a backup back",
    "services/restore_pending.py": "a restore that waits for the next start",
    "routes/backups.py": "a backup dropped on the page to restore",
    "services/update_steps.py": "how far an update got",
    "server_updater.py": "which backups an update made, for as long as it runs (#443)",
    "services/update_note.py": "what the page says about an update (#257)",
    "own_keys.py": "the keys to outside services, which no backup may hold (#440)",
    "data/made_up_businesses/new_york_big/inventory.py": "a dummy file, made in a temporary folder (#475)",
    "whole_files.py": "how the two below are written",
    "sign_in_keys.py": "the key for the saved sign-ins, in no backup on purpose (#584)",
    "ebay_limits.py": "how often eBay was asked today, which a restore must not turn back (#584)",
    "practice_copy.py": "the mark that says a folder is the practice copy",
    "offsite.py": "the state of the copy, and businesses brought back",
}


def test_no_new_kind_of_file_is_kept_where_the_backup_does_not_look():
    code = Path(cardlot.__file__).parent
    writing = re.compile(r"""\.write_(bytes|text)\(|open\(\s*["'][wax]|shutil\.(copy|move)|write_whole\(""")
    found = {
        path.relative_to(code).as_posix()
        for path in code.rglob("*.py")
        if writing.search(path.read_text(encoding="utf-8"))
    }
    assert found - set(WRITES_FILES) == set()
