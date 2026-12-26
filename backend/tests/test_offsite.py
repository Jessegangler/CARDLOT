"""The copy of the backups at another company (#445), with the real restic and a folder in place of that company. The
server is made up: its businesses have books of their own, and no services."""

import shutil
import sqlite3
from contextlib import closing

import pytest

from cardlot import offsite as module
from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.front_desk import accounts
from cardlot.front_desk.businesses import Businesses
from cardlot.front_desk.versions import Versions
from cardlot.models import Card, Role, User
from cardlot.offsite import Offsite, OffsiteFailed, Restic
from cardlot.services.backups import BackupPlan, back_up
from cardlot.services.restore_pending import restore_from_command_line
from cardlot.services.update_steps import UpdateFailed

pytestmark = pytest.mark.skipif(shutil.which("restic") is None, reason="restic is not installed here")


class MadeUpServer:
    def __init__(self, folder):
        self.data, self.desk, self.own = folder / "data", folder / "desk", folder / "own"
        for each in (self.data, self.desk):
            each.mkdir(parents=True)
        self.versions = Versions(folder / "versions")
        self.versions.root.mkdir()
        self.versions.use_at_desk("a" * 40)
        self.fails, self.system = set(), []
        self.offsite = Offsite(Restic(), self.versions, self.manage, self.data, self.desk, self.own, lambda _line: None)
        self.offsite._system = lambda *command: self.system.append(command[:2])

    def plan(self, number):
        folder = self.data / str(number)
        return BackupPlan(f"sqlite:///{folder / 'cardlot.db'}", folder / "files", folder / "backups")

    def manage(self, number, command, about):
        if number in self.fails:
            raise UpdateFailed("TEST the disk is full.")
        if command == "backup":
            back_up(self.plan(number))
        else:
            restore_from_command_line(self.plan(number), module.Path(about))

    def add(self, number, cards):
        (self.data / str(number) / "files").mkdir(parents=True)
        (self.data / str(number) / "files" / "TEST.jpg").write_bytes(b"TEST photo")
        engine = make_engine(self.plan(number).db_url)
        init_db(engine)
        with session_scope(make_session_factory(engine)) as session:
            session.add(User(username="sam", role=Role.APPROVER, desk_key=f"TEST-key-{number}"))
            session.add_all(Card(serial=f"TEST-{each}", description="TEST") for each in range(cards))
        engine.dispose()

    def lose(self):
        for folder in (self.data, self.desk, self.own):
            shutil.rmtree(folder)
        self.data.mkdir()

    def ask(self, number, question):
        with closing(sqlite3.connect(self.data / str(number) / "cardlot.db")) as books:
            return books.execute(question).fetchone()[0]


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setenv("RESTIC_REPOSITORY", str(tmp_path / "other company"))
    monkeypatch.setenv("RESTIC_PASSWORD", "TEST password")
    monkeypatch.setenv("RESTIC_CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setattr(module, "KEYS_DIR", tmp_path / "keys")
    made = MadeUpServer(tmp_path)
    accounts.open_database(made.desk).dispose()
    with Businesses(made.desk)._list() as businesses:
        for number, name in ((1, "TEST Alpha"), (2, "TEST Beta")):
            businesses.execute(
                "INSERT INTO businesses (number, name, state, made_at) VALUES (?, ?, 'open', '')", (number, name)
            )
    made.add(1, cards=2)
    made.add(2, cards=3)
    return made


def test_a_lost_server_comes_back_with_everyones_books_and_logins(server):
    server.offsite.copy()
    server.lose()
    server.offsite.copy()  # the timer, before anything is brought back: an empty copy would hide the real one
    server.offsite.bring_back()
    assert [server.ask(number, "SELECT COUNT(*) FROM cards") for number in (1, 2)] == [2, 3]
    assert server.ask(2, "SELECT desk_key FROM users") == "TEST-key-2"
    assert (server.data / "1/files/TEST.jpg").read_bytes() == b"TEST photo"
    assert [each.name for each in Businesses(server.desk).all()] == ["TEST Alpha", "TEST Beta"]
    assert server.versions.of(2) == "a" * 40
    assert server.system[0] == ("systemctl", "stop") and server.system[-1] == ("systemctl", "start")
    with pytest.raises(OffsiteFailed, match="businesses on this server already"):
        server.offsite.bring_back()


def test_nobody_can_read_the_copy_and_another_password_is_refused(server, tmp_path, monkeypatch):
    server.offsite.copy()
    copied = [file.read_bytes() for file in (tmp_path / "other company").rglob("*") if file.is_file()]
    assert copied and not any(b"TEST" in each or b"SQLite" in each for each in copied)
    monkeypatch.setenv("RESTIC_PASSWORD", "TEST another one")
    with pytest.raises(OffsiteFailed, match="isn't the one"):
        server.offsite.copy()
    assert server.offsite.state().copied_at and "isn't the one" in server.offsite.state().copy_problem


def test_every_month_another_business_is_tried(server):
    server.offsite.copy()
    server.offsite.test_if_due()
    assert server.offsite.state().tested_business == 1
    server.offsite.test_if_due()
    assert server.offsite.state().tested_business == 1  # not again this month
    server.offsite._note(tested_at="2020-01-31T00:00:00+00:00")
    server.offsite.test_if_due()
    assert server.offsite.state().tested_business == 2
    assert sorted(each.name for each in server.own.iterdir()) == ["front-desk.db", "lock", "state.json"]  # nothing left


def test_a_copy_that_does_not_come_back_whole_is_noticed_until_it_does(server, monkeypatch):
    server.offsite.copy()
    real = server.offsite.restic.bring

    def loses_a_photo(target, only):
        real(target, only)
        next(target.rglob("*.jpg")).write_bytes(b"")

    def no_backup(target, only):
        real(target, only)
        for each in target.rglob("*.db"):
            each.write_bytes(b"TEST broken")

    for broken in (loses_a_photo, no_backup, lambda *_: None):
        monkeypatch.setattr(server.offsite.restic, "bring", broken)
        with pytest.raises(OffsiteFailed, match="could not be brought back"):
            server.offsite.test_if_due()
    monkeypatch.setattr(server.offsite.restic, "bring", real)
    server.offsite.test_if_due()
    assert server.offsite.state().test_problem == ""


def test_one_business_that_fails_does_not_hold_up_the_others(server):
    server.offsite.copy()
    server.fails = {1}
    with pytest.raises(OffsiteFailed, match="Business 1 was not backed up"):
        server.offsite.copy()
    assert "Business 1" in server.offsite.state().copy_problem
    server.fails = set()
    server.offsite.copy()
    assert server.offsite.state().copy_problem == ""


def test_a_business_that_lost_its_books_is_named_and_its_backups_stay_in_the_copy(server):
    server.offsite.copy()
    (server.data / "2/cardlot.db").unlink()
    with pytest.raises(OffsiteFailed, match="Business 2 has no books"):
        server.offsite.copy()
    server.lose()
    server.offsite.bring_back()
    assert server.ask(2, "SELECT COUNT(*) FROM cards") == 3


def test_bringing_back_again_brings_only_who_is_missing(server):
    server.offsite.copy()
    server.lose()
    server.fails = {2}
    with pytest.raises(OffsiteFailed, match="Business 2 did not come back"):
        server.offsite.bring_back()
    assert server.system[-1] == ("systemctl", "start")
    assert server.versions.is_kept_closed(2) and not server.versions.is_kept_closed(1)
    with closing(sqlite3.connect(server.data / "1/cardlot.db")) as books, books:  # they work on meanwhile
        books.execute("DELETE FROM cards")

    server.fails = set()
    server.offsite.bring_back()
    assert [server.ask(number, "SELECT COUNT(*) FROM cards") for number in (1, 2)] == [0, 3]
    assert not server.versions.is_kept_closed(2)


def test_one_that_was_cut_off_is_finished_before_anything_is_sent(server, monkeypatch):
    server.offsite.copy()
    server.lose()

    def power_cut(*_):
        raise KeyboardInterrupt

    monkeypatch.setattr(server.offsite, "_bring_one", power_cut)
    with pytest.raises(KeyboardInterrupt):
        server.offsite.bring_back()
    monkeypatch.delattr(server.offsite, "_bring_one")
    with pytest.raises(OffsiteFailed, match="was cut off"):
        server.offsite.copy()
    server.offsite.bring_back()
    assert [server.ask(number, "SELECT COUNT(*) FROM cards") for number in (1, 2)] == [2, 3]
    server.offsite.copy()


def test_a_business_that_is_nowhere_in_the_copy_is_named(server):
    shutil.rmtree(server.data / "2")
    with pytest.raises(OffsiteFailed, match="Business 2 has no books"):
        server.offsite.copy()
    server.lose()
    with pytest.raises(OffsiteFailed, match="Business 2 did not come back: it has no backups"):
        server.offsite.bring_back()
    assert server.ask(1, "SELECT COUNT(*) FROM cards") == 2


def test_only_one_at_a_time(server):
    with server.offsite._alone():
        for what in (server.offsite.copy, server.offsite.test, server.offsite.bring_back):
            with pytest.raises(OffsiteFailed, match="busy already"):
                what()


def test_links_in_a_business_folder_are_not_followed(server, tmp_path):
    (tmp_path / "secret").write_text("TEST of someone else")
    server.offsite.copy()
    (server.data / "1/backups/files/link").symlink_to(tmp_path / "secret")
    server.offsite.copy()
    server.lose()
    server.offsite.bring_back()
    assert not (server.data / "1/backups/files/link").exists()


def test_a_deleted_business_leaves_every_copy_and_the_others_stay(server, tmp_path):
    server.offsite.copy()
    server.offsite.copy()
    shutil.rmtree(server.data / "2")
    with sqlite3.connect(server.desk / "front-desk.db") as desk:
        desk.execute("DELETE FROM businesses WHERE number = 2")
        desk.execute(
            "INSERT INTO audit_log (at, username, action, object_type, object_id, detail) VALUES ('2026-12-26', '', 'business.delete', 'business', '2', '')"
        )
    desk.close()
    server.offsite.copy()
    assert server.offsite.state().forgotten == [2]

    copies = server.offsite.restic._newest_first()
    assert len(copies) == 3
    lists = 0
    for copy in copies:
        shutil.rmtree(tmp_path / "look", ignore_errors=True)
        server.offsite.restic.bring(tmp_path / "look", snapshot=copy)
        here = module._under(tmp_path / "look", server.data)
        assert [each.name for each in here.iterdir()] == ["1"]
        lists += module._under(tmp_path / "look", server.own / "front-desk.db").exists()
    assert lists == 1
    server.lose()
    server.offsite.bring_back()
    assert server.ask(1, "SELECT COUNT(*) FROM cards") == 2


def test_a_folder_that_is_gone_is_no_reason_to_forget_anything(server):
    server.offsite.copy()
    shutil.rmtree(server.data / "2")
    with pytest.raises(OffsiteFailed, match="Business 2 has no books"):
        server.offsite.copy()
    assert server.offsite.state().forgotten == []
