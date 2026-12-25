"""Update CARDLOT to the newest claude/restructure-app, and go back to the version it had if anything fails (#257).

The steps, in order: check, close CARDLOT, back up, update the code, install what changed, open CARDLOT again and check
that it answers. If updating, installing or opening fails, the old version comes back: its code (``git reset --keep``,
which refuses to touch local changes), what it had installed, and the backup if the new version had started, because it
may have upgraded the database.

Each step is written down (``STEP_FILE``, inside ``.git`` so git never sees it) before it starts. If the PC switches off
halfway, the next start goes back to the version from before (``finish_or_go_back``).

Nothing here is Windows-only. Closing, opening, backing up and installing go through ``Machine``; ``cardlot/updater.py``
has the Windows PC's, and ``cardlot/server_updater.py`` the online version's (#81). Only the standard library is used,
so installing new packages never trips over a file this program holds open.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass, field
from enum import StrEnum
from pathlib import Path
from typing import Protocol

from ..config import REPO_DIR
from .updates import BRANCH, MAX_CHANGES, REPOSITORY

GITHUB_SOURCE = f"https://github.com/{REPOSITORY}.git"
NEWEST_REF = f"refs/remotes/origin/{BRANCH}"
STEP_FILE = "cardlot-update.json"
BACKEND_DEPENDENCIES = "backend/pyproject.toml"
FRONTEND_DEPENDENCIES = "frontend/package-lock.json"
# Room for the backup, the new packages and the new code, with some to spare.
MIN_FREE_BYTES = 1024**3
LOCAL_CHANGES_NAMED = 5
OUTPUT_LINES_KEPT = 8


class UpdateStopped(Exception):
    """A check said no before anything was changed. CARDLOT stays as it is. The message is for the person."""


class UpdateFailed(Exception):
    """A step failed. The message says which, in plain words."""


class Machine(Protocol):
    """The parts that depend on where CARDLOT runs."""

    def stop_cardlot(self) -> None: ...

    def start_cardlot(self) -> None: ...

    def cardlot_answers(self) -> bool:
        """Wait a while for CARDLOT to answer; False if it never did."""
        ...

    def practice_copy_open(self) -> bool: ...

    def back_up(self) -> Path:
        """Make a checked backup and return its file. Raises UpdateFailed."""
        ...

    def restore(self, backup: Path) -> None:
        """Put the backup in place of the books, with CARDLOT closed. Raises UpdateFailed."""
        ...

    def install_backend(self) -> None: ...

    def install_frontend(self) -> None: ...

    def opened_by_start_script(self) -> bool:
        """Whether the running CARDLOT is one this machine can close and open again."""
        ...

    def open_updater(self) -> None:
        """Start the update program beside CARDLOT, so that it lives on when CARDLOT closes."""
        ...


class Step(StrEnum):
    CLOSING = "closing"
    BACKING_UP = "backing up"
    UPDATING_CODE = "updating the code"
    STARTING = "opening the new version"


@dataclass
class Progress:
    """What the step file holds: enough to go back after the PC switched off."""

    old_commit: str
    new_commit: str
    step: str
    backup: str = ""


@dataclass(frozen=True)
class Plan:
    """A newer version is ready: from ``old_commit`` to ``new_commit``."""

    old_commit: str
    new_commit: str
    new_date: str  # YYYY-MM-DD, for "the version of 2026-12-22"
    changes: list[str] = field(default_factory=list)  # titles of what was merged since, newest first


@dataclass(frozen=True)
class Outcome:
    updated: bool
    message: str


Report = Callable[[str], None]


def run(command: list[str], cwd: Path) -> str:
    """Run a command and return what it printed. Raises UpdateFailed with its last lines if it fails."""
    try:
        done = subprocess.run(command, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    except OSError as missing:
        raise UpdateFailed(f"{command[0]} could not be started ({missing}).") from missing
    if done.returncode != 0:
        said = (done.stderr.strip() or done.stdout.strip()).splitlines()[-OUTPUT_LINES_KEPT:]
        raise UpdateFailed(f"`{' '.join(command[:3])}` failed: " + " ".join(said))
    return done.stdout


class Updater:
    def __init__(
        self,
        machine: Machine,
        repo: Path = REPO_DIR,
        data_dir: Path | None = None,
        source: str = GITHUB_SOURCE,
        frontend_needs: str = FRONTEND_DEPENDENCIES,
        opened_with: str = "start-cardlot",
    ) -> None:
        """``frontend_needs``: a change in this file or folder means the frontend has to be installed again.
        ``opened_with``: how a person opens CARDLOT here, for when it doesn't open by itself."""
        self.machine = machine
        self.repo = repo
        self.data_dir = data_dir
        self.source = source  # never from the browser: only tests change it, to a folder
        self.frontend_needs = frontend_needs
        self.opened_with = opened_with

    # ----- 1. Check, with CARDLOT still open

    def check(self) -> Plan | None:
        """Is a newer version ready, and may it be put in? None when this is the newest. Raises UpdateStopped."""
        try:
            return self._check()
        except UpdateFailed as failed:
            raise UpdateStopped(str(failed)) from failed

    def _check(self) -> Plan | None:
        branch = self._git("symbolic-ref", "--quiet", "--short", "HEAD", may_fail=True).strip()
        if branch != BRANCH:
            raise UpdateStopped(
                f"This copy of CARDLOT is on {branch or 'no branch'}, not {BRANCH}, so nothing was updated. "
                "Someone is working on it here: ask them."
            )
        changed = self._git("status", "--porcelain", "--untracked-files=no").splitlines()
        if changed:
            named = ", ".join(line[3:] for line in changed[:LOCAL_CHANGES_NAMED])
            raise UpdateStopped(
                f"Files were changed on this PC ({named}), so nothing was updated: updating could undo that work. "
                "Ask whoever changed them."
            )
        if self.machine.practice_copy_open():
            raise UpdateStopped("The practice copy is open. Close both of its windows first, then update again.")
        try:
            self._git("fetch", "--quiet", self.source, f"+refs/heads/{BRANCH}:{NEWEST_REF}")
        except UpdateFailed as offline:
            raise UpdateStopped("GitHub can't be reached, so nothing was updated. Check the internet.") from offline
        old = self._commit("HEAD")
        newest = self._commit(NEWEST_REF)
        if old == newest:
            return None
        if not self._is_ancestor(old, newest):
            raise UpdateStopped(
                "This PC has changes that aren't on GitHub yet, so nothing was updated: updating could lose them. "
                "Ask whoever made them to send them first."
            )
        self._enough_room()
        return Plan(old, newest, self._git("log", "-1", "--format=%cs", newest).strip(), self._titles(old, newest))

    def _enough_room(self) -> None:
        for folder in filter(None, (self.repo, self.data_dir)):
            place = folder if folder.exists() else folder.parent
            if shutil.disk_usage(place).free < MIN_FREE_BYTES:
                raise UpdateStopped(f"The disk with {folder} is nearly full, so nothing was updated. Free up 1 GB.")

    # ----- 2 to 5. Close, back up, update, install, open

    def update(self, plan: Plan, report: Report = print) -> Outcome:
        progress = Progress(plan.old_commit, plan.new_commit, Step.CLOSING)
        self._write(progress)
        report("Closing CARDLOT…")
        self.machine.stop_cardlot()

        self._move_to(progress, Step.BACKING_UP)
        report("Saving a backup…")
        try:
            progress.backup = str(self.machine.back_up())
        except UpdateFailed as failed:
            self._forget()
            opened = self._open_again()
            return Outcome(False, f"The backup failed, so nothing was updated. {failed} {opened}")

        try:
            self._move_to(progress, Step.UPDATING_CODE)
            report("Getting the new version…")
            self._git("merge", "--ff-only", "--quiet", plan.new_commit)
            report("Installing what changed…")
            self._install_changed(plan.old_commit, plan.new_commit)
            self._move_to(progress, Step.STARTING)
            report("Opening CARDLOT again…")
            self.machine.start_cardlot()
            if not self.machine.cardlot_answers():
                raise UpdateFailed("The new version did not start.")
        except UpdateFailed as failed:
            report("Something went wrong. Putting back the version you had…")
            return self._go_back(progress, str(failed), open_again=True)
        self._forget()
        what = "".join(f"\n  - {title}" for title in plan.changes)
        return Outcome(True, f"Updated. CARDLOT is now the version of {plan.new_date}. What's new:{what}")

    # ----- 6. Go back

    def finish_or_go_back(self, open_again: bool) -> Outcome | None:
        """After an update that was cut off (the PC switched off, the window was closed), go back to the version from
        before it. None when no update was cut off."""
        progress = self._read()
        if progress is None:
            return None
        if progress.step in (Step.CLOSING, Step.BACKING_UP):
            self._forget()
            opened = self._open_again() if open_again else ""
            return Outcome(False, f"The last update was cut off before it changed anything. {opened}".strip())
        # Going back may have been cut off too: then the old code is back already, but not what it had installed.
        may_be_installed = self._changed_files(progress.old_commit, progress.new_commit)
        return self._go_back(
            progress, f"The last update was cut off while {progress.step}.", open_again, may_be_installed
        )

    def _go_back(
        self, progress: Progress, reason: str, open_again: bool, may_be_installed: Iterable[str] = ()
    ) -> Outcome:
        self.machine.stop_cardlot()
        problems: list[str] = []
        changed = self._changed_files(progress.old_commit, "HEAD").union(may_be_installed)
        try:
            self._git("reset", "--keep", "--quiet", progress.old_commit)
        except UpdateFailed as refused:
            problems.append(f"The old code could not be put back ({refused}).")
        for problem in self._install(changed):
            problems.append(f"What the old version had installed could not be put back ({problem}).")
        if progress.step == Step.STARTING and progress.backup:
            try:
                self.machine.restore(Path(progress.backup))
            except UpdateFailed as failed:
                problems.append(f"The backup from just before could not be put back ({failed}).")
        self._forget()
        if problems:
            return Outcome(False, " ".join([reason, *problems, "Ask for help before using CARDLOT."]))
        books = " Your books are as they were before the update." if progress.backup else ""
        opened = self._open_again() if open_again else ""
        return Outcome(False, f"{reason} The version you had is back.{books} {opened}".strip())

    def _open_again(self) -> str:
        self.machine.start_cardlot()
        if self.machine.cardlot_answers():
            return "CARDLOT is open again."
        return f"CARDLOT did not open again: start it with {self.opened_with}, and ask for help if it still doesn't."

    # ----- Installing

    def _install_changed(self, old: str, new: str) -> None:
        problems = self._install(self._changed_files(old, new))
        if problems:
            raise UpdateFailed(" ".join(problems))

    def _install(self, changed: set[str]) -> list[str]:
        """Install for each side with a change that needs it. The problems, in words; empty when all went well."""
        problems = []
        for needs, install in (
            (BACKEND_DEPENDENCIES, self.machine.install_backend),
            (self.frontend_needs, self.machine.install_frontend),
        ):
            if any(name.startswith(needs) for name in changed):
                try:
                    install()
                except UpdateFailed as failed:
                    problems.append(f"Installing for {needs} failed: {failed}")
        return problems

    # ----- Git

    def _git(self, *args: str, may_fail: bool = False) -> str:
        try:
            return run(["git", "-C", str(self.repo), *args], self.repo)
        except UpdateFailed:
            if may_fail:
                return ""
            raise

    def _commit(self, ref: str) -> str:
        return self._git("rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}").strip()

    def _is_ancestor(self, old: str, new: str) -> bool:
        try:
            self._git("merge-base", "--is-ancestor", old, new)
        except UpdateFailed:
            return False
        return True

    def _titles(self, old: str, new: str) -> list[str]:
        return self._git("log", f"--max-count={MAX_CHANGES}", "--format=%s", f"{old}..{new}").splitlines()

    def _changed_files(self, old: str, new: str) -> set[str]:
        return set(self._git("diff", "--name-only", old, new).splitlines())

    # ----- The step file

    def git_dir(self) -> Path:
        return Path(self._git("rev-parse", "--absolute-git-dir").strip())

    def _step_file(self) -> Path:
        return self.git_dir() / STEP_FILE

    def _write(self, progress: Progress) -> None:
        self._step_file().write_text(json.dumps(asdict(progress)), encoding="utf-8")

    def _move_to(self, progress: Progress, step: Step) -> None:
        progress.step = step
        self._write(progress)

    def _read(self) -> Progress | None:
        try:
            return Progress(**json.loads(self._step_file().read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None
        except (ValueError, TypeError) as damaged:
            raise UpdateFailed(f"The note about the last update ({self._step_file()}) can't be read.") from damaged

    def _forget(self) -> None:
        self._step_file().unlink(missing_ok=True)
