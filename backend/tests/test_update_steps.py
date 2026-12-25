"""The update button's steps (#257): the checks, updating, and going back when something fails. GitHub is a folder made
here, CARDLOT is a pretend machine, and every commit and file is made up."""

import subprocess
from pathlib import Path

import pytest

from cardlot.services.update_steps import (
    BACKEND_DEPENDENCIES,
    BRANCH,
    STEP_FILE,
    Step,
    UpdateFailed,
    Updater,
    UpdateStopped,
)
from cardlot.updater import backup_named_in, cardlot_windows

BACKUP = Path("TEST-backups/cardlot-checked-20261222-120000.db")


class PretendPc:
    """Writes down what was done to it. `fail` names the one step that goes wrong."""

    def __init__(self, fail: str = "", practice_open: bool = False) -> None:
        self.fail = fail
        self.practice_open = practice_open
        self.done: list[str] = []
        self.starts = 0

    def _do(self, step: str) -> None:
        self.done.append(step)
        if step == self.fail:
            raise UpdateFailed(f"TEST {step} went wrong.")

    def stop_cardlot(self) -> None:
        self.done.append("stop")

    def start_cardlot(self) -> None:
        self.starts += 1
        self.done.append("start")

    def cardlot_answers(self) -> bool:
        # Only the first start (the new version) can fail to answer; the old version always opens again.
        return not (self.fail == "answer" and self.starts == 1)

    def practice_copy_open(self) -> bool:
        return self.practice_open

    def back_up(self) -> Path:
        self._do("back up")
        return BACKUP

    def restore(self, backup: Path) -> None:
        self._do(f"restore {backup.name}")

    def install_backend(self) -> None:
        self._do("install backend")

    def install_frontend(self) -> None:
        self._do("install frontend")


def git(folder: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(folder), *args], capture_output=True, text=True, check=True).stdout.strip()


def commit(folder: Path, name: str, text: str, title: str) -> str:
    path = folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    git(folder, "add", name)
    git(folder, "-c", "user.name=TEST", "-c", "user.email=test@example.com", "commit", "-q", "-m", title)
    return git(folder, "rev-parse", "HEAD")


@pytest.fixture
def repos(tmp_path):
    """`github`, a stand-in for GitHub one change ahead, and `pc`, this PC's copy on the older version."""
    github = tmp_path / "github"
    github.mkdir()
    git(github, "init", "-q", "-b", BRANCH)
    commit(github, BACKEND_DEPENDENCIES, "TEST old dependencies\n", "TEST first version")
    pc = tmp_path / "pc"
    subprocess.run(["git", "clone", "-q", "-b", BRANCH, str(github), str(pc)], check=True)
    return github, pc


def updater(pc: Path, github: Path, machine: PretendPc) -> Updater:
    return Updater(machine, repo=pc, source=str(github))


def test_one_click_updates_and_installs_only_what_changed(repos):
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    new = commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST change the backend (#2)")
    machine = PretendPc()
    steps = updater(pc, github, machine)

    plan = steps.check()
    assert plan.old_commit == old and plan.new_commit == new and plan.changes == ["TEST change the backend (#2)"]
    outcome = steps.update(plan, report=lambda _: None)

    assert outcome.updated and "TEST change the backend (#2)" in outcome.message
    assert git(pc, "rev-parse", "HEAD") == new
    assert machine.done == ["stop", "back up", "install backend", "start"]
    assert not (pc / ".git" / STEP_FILE).exists()


def test_on_a_server_any_change_to_the_screens_builds_them_again(repos):
    github, pc = repos
    commit(github, "frontend/src/TEST.tsx", "TEST a new screen\n", "TEST change a screen (#3)")
    machine = PretendPc()
    server = Updater(machine, repo=pc, source=str(github), frontend_needs="frontend/")
    assert server.update(server.check(), report=lambda _: None).updated
    assert machine.done == ["stop", "back up", "install frontend", "start"]


def test_the_newest_version_needs_nothing(repos):
    github, pc = repos
    assert updater(pc, github, PretendPc()).check() is None


@pytest.mark.parametrize(
    ("make_it_so", "said"),
    [
        (lambda pc: (pc / BACKEND_DEPENDENCIES).write_text("TEST typed on this PC\n"), "Files were changed"),
        (lambda pc: git(pc, "checkout", "-q", "-b", "TEST-other-branch"), "not claude/restructure-app"),
        (lambda pc: commit(pc, "TEST.txt", "TEST\n", "TEST not sent yet"), "aren't on GitHub"),
    ],
)
def test_checks_stop_before_anything_changes(repos, make_it_so, said):
    github, pc = repos
    commit(github, "TEST.md", "TEST\n", "TEST newer")
    make_it_so(pc)
    before = git(pc, "rev-parse", "HEAD")
    machine = PretendPc()
    with pytest.raises(UpdateStopped, match=said):
        updater(pc, github, machine).check()
    assert machine.done == [] and git(pc, "rev-parse", "HEAD") == before


def test_no_internet_and_an_open_practice_copy_stop_too(repos, tmp_path):
    github, pc = repos
    with pytest.raises(UpdateStopped, match="GitHub can't be reached"):
        updater(pc, tmp_path / "TEST-nowhere", PretendPc()).check()
    with pytest.raises(UpdateStopped, match="practice copy is open"):
        updater(pc, github, PretendPc(practice_open=True)).check()


def test_a_failed_backup_changes_nothing_and_opens_cardlot_again(repos):
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    commit(github, "TEST.md", "TEST\n", "TEST newer")
    machine = PretendPc(fail="back up")
    steps = updater(pc, github, machine)

    outcome = steps.update(steps.check(), report=lambda _: None)

    assert not outcome.updated and "backup failed" in outcome.message and "open again" in outcome.message
    assert git(pc, "rev-parse", "HEAD") == old
    assert machine.done == ["stop", "back up", "start"]


def test_a_new_version_that_does_not_start_goes_back_with_the_books_from_before(repos):
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST broken start")
    machine = PretendPc(fail="answer")
    steps = updater(pc, github, machine)

    outcome = steps.update(steps.check(), report=lambda _: None)

    assert not outcome.updated and "did not start" in outcome.message and "books are as they were" in outcome.message
    assert git(pc, "rev-parse", "HEAD") == old
    assert (pc / BACKEND_DEPENDENCIES).read_text() == "TEST old dependencies\n"
    assert machine.done == [
        "stop",
        "back up",
        "install backend",
        "start",
        "stop",
        "install backend",  # what the old version had, back again
        f"restore {BACKUP.name}",
        "start",
    ]
    assert not (pc / ".git" / STEP_FILE).exists()


def test_a_failed_install_goes_back_without_touching_the_books(repos):
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST new package")
    machine = PretendPc(fail="install backend")
    steps = updater(pc, github, machine)

    outcome = steps.update(steps.check(), report=lambda _: None)

    assert not outcome.updated and git(pc, "rev-parse", "HEAD") == old
    assert not any(done.startswith("restore") for done in machine.done)


def test_after_the_pc_switched_off_halfway_the_next_start_goes_back(repos):
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST newer")
    switched_off = PretendPc()
    steps = updater(pc, github, switched_off)
    plan = steps.check()
    # Updated and started, then the power went: the step file still says "opening the new version".
    switched_off.start_cardlot = lambda: (_ for _ in ()).throw(KeyboardInterrupt)
    with pytest.raises(KeyboardInterrupt):
        steps.update(plan, report=lambda _: None)
    assert git(pc, "rev-parse", "HEAD") == plan.new_commit

    next_start = PretendPc()
    outcome = updater(pc, github, next_start).finish_or_go_back(open_again=False)

    assert Step.STARTING in outcome.message and git(pc, "rev-parse", "HEAD") == old
    assert f"restore {BACKUP.name}" in next_start.done and "start" not in next_start.done
    assert updater(pc, github, PretendPc()).finish_or_go_back(open_again=False) is None


def test_going_back_that_was_cut_off_too_still_puts_back_what_was_installed(repos):
    github, pc = repos
    old = git(pc, "rev-parse", "HEAD")
    commit(github, BACKEND_DEPENDENCIES, "TEST new dependencies\n", "TEST broken start")
    switched_off = PretendPc(fail="answer")
    installs = []

    def install_backend():
        installs.append("install")
        if len(installs) == 2:  # the first is the new version's; the power goes during the old version's
            raise KeyboardInterrupt

    switched_off.install_backend = install_backend
    steps = updater(pc, github, switched_off)
    with pytest.raises(KeyboardInterrupt):
        steps.update(steps.check(), report=lambda _: None)
    assert git(pc, "rev-parse", "HEAD") == old  # the old code is back, with the new version's packages

    next_start = PretendPc()
    updater(pc, github, next_start).finish_or_go_back(open_again=False)

    assert next_start.done == ["stop", "install backend", f"restore {BACKUP.name}"]


def test_only_this_copys_two_cardlot_windows_are_closed():
    repo = Path("C:\\Users\\TEST\\CARDLOT")
    processes = [
        {
            "ProcessId": 1,
            "CommandLine": 'cmd /k "cd /d "C:\\Users\\TEST\\CARDLOT\\scripts\\..\\backend" && '
            '.venv\\Scripts\\python -m uvicorn cardlot.api:app --port 8000"',
        },
        {
            "ProcessId": 2,
            "CommandLine": 'cmd /k "cd /d "C:\\Users\\TEST\\CARDLOT\\scripts\\..\\frontend" && npm run dev"',
        },
        {
            "ProcessId": 3,
            "CommandLine": 'cmd /k "cd /d "C:\\Users\\TEST\\CARDLOT\\scripts\\..\\backend" && '
            '.venv\\Scripts\\python -m uvicorn cardlot.api:app --port 8200"',
        },
        {
            "ProcessId": 4,
            "CommandLine": 'cmd /k "cd /d "C:\\Users\\TEST\\CARDLOT\\scripts\\..\\frontend" && '
            'npm run dev -- --port 5273 --strictPort"',
        },
        {"ProcessId": 5, "CommandLine": 'cmd /k "cd /d "C:\\Users\\TEST\\CARDLOT2\\frontend" && npm run dev"'},
        {"ProcessId": 6, "CommandLine": None},
    ]
    assert cardlot_windows(processes, repo) == [1, 2]


def test_the_backup_file_is_read_from_what_manage_said():
    assert backup_named_in("Saved C:\\TEST\\backups\\cardlot-checked-20261222-120000.db.") == Path(
        "C:\\TEST\\backups\\cardlot-checked-20261222-120000.db"
    )
    second_folder_missing = "Saved C:\\TEST\\b\\cardlot-checked-1.db. The second folder can't be found."
    assert backup_named_in(second_folder_missing) == Path("C:\\TEST\\b\\cardlot-checked-1.db")
    assert backup_named_in("The backup was not made: TEST disk full") is None
