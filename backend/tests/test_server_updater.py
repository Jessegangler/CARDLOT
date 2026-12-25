"""An update on a server that was cut off, such as by a lost connection (#81): what was entered since must survive."""

import pytest
from test_update_steps import BACKUP, PretendPc, commit, git, repos  # noqa: F401 (repos is a fixture)

from cardlot import server_updater
from cardlot.services.update_steps import BACKEND_DEPENDENCIES, UpdateFailed
from cardlot.updater import update_now


class PretendServer(PretendPc):
    """Keeps the service closed the way the real one does. ``cut_off`` names where the connection drops."""

    cut_off = ""
    answering = True

    def stop_cardlot(self):
        super().stop_cardlot()
        server_updater.KEEP_CLOSED.touch()

    def start_cardlot(self):
        server_updater.KEEP_CLOSED.unlink(missing_ok=True)
        super().start_cardlot()

    def cardlot_answers(self):
        if self.cut_off == "waiting":
            raise KeyboardInterrupt
        return self.answering

    def install_backend(self):
        if self.cut_off == "installing":
            raise KeyboardInterrupt
        super().install_backend()


@pytest.fixture
def cut_off(repos, tmp_path, monkeypatch):  # noqa: F811
    """Cuts an update off, and returns the copy of the code, its versions and an updater for the next time."""
    github, code = repos
    monkeypatch.setattr(server_updater, "KEEP_CLOSED", tmp_path / "keep-closed")
    old = git(code, "rev-parse", "HEAD")
    new = commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST newer")

    def cut(where):
        server = PretendServer()
        server.cut_off = where
        updater = server_updater.OnlineUpdater(server, repo=code, source=str(github))
        with pytest.raises(KeyboardInterrupt):
            updater.update(updater.check(), report=lambda _: None)
        updater.machine = PretendServer()
        return updater, lambda: git(code, "rev-parse", "HEAD"), old, new

    return cut


def test_a_new_version_that_opened_is_kept_with_everything_entered_since(cut_off):
    updater, version, _old, new = cut_off("waiting")
    assert not server_updater.KEEP_CLOSED.exists()  # people work in it now

    assert update_now(updater) == 0
    assert version() == new and updater.machine.done == []
    assert updater.finish_or_go_back(open_again=True) is None  # settled


def test_a_new_version_that_opened_but_does_not_answer_now_goes_back_only_when_asked(cut_off):
    updater, version, old, new = cut_off("waiting")
    updater.machine.answering = False
    with pytest.raises(UpdateFailed, match="--go-back"):
        update_now(updater)
    assert version() == new and updater.machine.done == []

    updater.go_back_anyway, updater.machine.answering = True, True
    update_now(updater)
    assert version() == old and f"restore {BACKUP.name}" in updater.machine.done


def test_cut_off_halfway_it_stays_closed_and_goes_back_the_next_time(cut_off):
    updater, version, old, _new = cut_off("installing")
    assert server_updater.KEEP_CLOSED.exists()

    update_now(updater)
    assert version() == old and not server_updater.KEEP_CLOSED.exists()
    assert not any(done.startswith("restore") for done in updater.machine.done)  # the books were never touched
