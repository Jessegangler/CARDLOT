"""The "Update CARDLOT" button (#257): what stops it, and that it always ends with CARDLOT open and a plain message.
GitHub is a folder made here, CARDLOT is a pretend machine, and everything is made up."""

from datetime import date

import pytest
from conftest import sign_in
from test_update_steps import PretendPc, commit, git, repos, updater  # noqa: F401 (repos is a fixture)

from cardlot import deps
from cardlot.db import session_scope
from cardlot.models import WhatnotShow
from cardlot.routes import updates
from cardlot.services import update_note
from cardlot.services.update_note import NOTE_FILE
from cardlot.services.update_steps import BACKEND_DEPENDENCIES
from cardlot.updater import update_from_page


class PretendPcWithButton(PretendPc):
    opened = 0

    def opened_by_start_script(self) -> bool:
        return True

    def open_updater(self) -> None:
        self.opened += 1


@pytest.fixture
def pc_behind(repos, monkeypatch):  # noqa: F811
    """This PC is one version behind, and the button works on it."""
    github, pc = repos
    commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST newer")
    machine = PretendPcWithButton()
    monkeypatch.setattr(updates, "this_pc", lambda: updater(pc, github, machine))
    return machine


def test_one_press_starts_one_update_and_the_page_can_follow_it(client, pc_behind):
    headers = sign_in(client, "test-approver")
    assert client.get("/api/update", headers=headers).json() is None
    assert client.post("/api/update", headers=headers).json()["state"] == "starting"
    assert client.get("/api/update", headers=headers).json()["state"] == "starting"
    again = client.post("/api/update", headers=headers)
    assert (again.status_code, pc_behind.opened) == (400, 1) and "under way" in again.json()["detail"]


def test_what_stops_it_before_anything_closes(client, pc_behind, monkeypatch):
    approver = sign_in(client, "test-approver")
    assert client.post("/api/update", headers=sign_in(client, "test-accountant")).status_code == 403
    with monkeypatch.context() as elsewhere:
        elsewhere.setattr(deps, "LOCAL_HOSTS", set())
        assert "only done on the PC" in client.post("/api/update", headers=approver).json()["detail"]
    with session_scope(client.app.state.session_factory) as session:
        session.add(WhatnotShow(name="TEST show", show_date=date(2026, 12, 1)))
    assert "Whatnot show" in client.post("/api/update", headers=approver).json()["detail"]
    assert pc_behind.opened == 0 and pc_behind.done == []


def test_even_a_crash_puts_the_old_version_back_and_says_so(repos):  # noqa: F811
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST newer")
    machine = PretendPc()
    installs = []

    def crash_the_first_time() -> None:
        installs.append("install")
        if len(installs) == 1:
            raise OSError("TEST crash")

    machine.install_backend = crash_the_first_time
    steps = updater(pc, github, machine)
    assert update_from_page(steps) == 1
    note = update_note.read(steps.git_dir() / NOTE_FILE)
    assert (note.state, note.updated) == (update_note.DONE, False)
    assert "TEST crash" in note.message and "The version you had is back" in note.message
    assert git(pc, "rev-parse", "HEAD") == old and machine.done[-1] == "start"


def test_an_update_cut_off_by_the_power_is_said_at_the_next_start(tmp_path):
    note = tmp_path / NOTE_FILE
    update_note.step(note, "Saving a backup…")
    update_note.cut_off(note, "")
    assert update_note.read(note).message == update_note.CUT_OFF
