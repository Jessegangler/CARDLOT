"""Update CARDLOT on a server (#81, #445, docs/ONLINE.md): run by `cardlot-update`, as root.

    cardlot-update                  look for a newer version, or go on with the one that is on its way
    cardlot-update --newest         leave that one, and start with the newest, such as when it has a mistake
    cardlot-update --go-back <n>    give business <n> the version and the books from before its last update

A version goes to one business first, then to a few, then to all, one wave each time this is run. Meanwhile each
business runs its own (front_desk/versions.py). It is closed only while its own books are saved and the new version
opens. If that fails, only that business goes back, and the others go on. The front desk comes last, so it always has to
work with businesses that are one version ahead.

Every step is written down first (``Rollout``), so an update that was cut off is settled the next time this runs. A
business that was opened with the new version may have been worked in, so its old books only come back when asked.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Protocol

from .errors import BookkeepingError
from .front_desk.server import ThisServer
from .front_desk.versions import BUSINESSES, DESK, Versions
from .services.update_steps import GITHUB_SOURCE, Machine, Plan, UpdateFailed, Updater, UpdateStopped, run
from .updater import answers, backup_named_in
from .whole_files import write_whole

CODE_DIR = Path("/opt/cardlot")  # the copy of the repository that the versions are made from
DATA_DIR = Path("/var/lib/cardlot")  # a folder per business, named by its number
SERVICE = "cardlot"
HEALTH = "http://127.0.0.1:8000/health"  # only good when every business answers
MANAGE = "cardlot-manage"  # runs CARDLOT's commands for one business, as its own user and in its own version
SERVER_FILES = "scripts/server"
BUILD = f"{SERVER_FILES}/build-version.sh"
BUILT = ".built"
SCREENS = "screens"  # the files of every version's screens together: their names never clash
ROLLOUT_FILE = "rollout.json"
WAVES = (1, 3)  # how many businesses get it first, and next. After that everyone else
OPENING_SECONDS = 20
POLL_SECONDS = 1
SHORT = 7
SETUP_CHANGED = (
    "The server's own files changed too. Run scripts/server/setup.sh again, with the same web address and time zone."
)

# Where a business is in its update, in case it is cut off there.
CLOSING, OPENED, GOING_BACK = "closing", "opened", "going back"

Report = Callable[[str], None]


class Server(Protocol):
    """The parts that need a real server."""

    def businesses(self) -> list[int]: ...

    def open(self, number: int) -> bool:
        """Whether it answers after a while."""
        ...

    def close(self, number: int) -> None: ...

    def back_up(self, number: int) -> Path: ...

    def restore(self, number: int, backup: Path) -> None: ...

    def build(self, version: str) -> None: ...

    def restart_desk(self) -> bool:
        """This closes and opens every business too. Whether all of them answer after a while."""
        ...


class OnlineServer:
    """CARDLOT as scripts/server/setup.sh set it up."""

    def __init__(self) -> None:
        self._desk = ThisServer()

    def businesses(self) -> list[int]:
        return businesses_here()

    def open(self, number: int) -> bool:
        try:
            self._desk.open(number)
        except BookkeepingError:
            return False
        return True

    def close(self, number: int) -> None:
        self._desk.close(number)

    def back_up(self, number: int) -> Path:
        done = subprocess.run([MANAGE, str(number), "backup", "--before-update"], capture_output=True, text=True)
        # As on a PC: a second folder that is missing fails the command, but the checked backup here was made.
        backup = backup_named_in(done.stdout + "\n" + done.stderr)
        if backup is None or not backup.exists():
            raise UpdateFailed((done.stderr or done.stdout).strip() or "The backup was not made.")
        return backup

    def restore(self, number: int, backup: Path) -> None:
        run([MANAGE, str(number), "restore", str(backup)], CODE_DIR)

    def build(self, version: str) -> None:
        run(["bash", str(CODE_DIR / BUILD), version], CODE_DIR)

    def restart_desk(self) -> bool:
        subprocess.run(["systemctl", "restart", SERVICE], capture_output=True)
        # They open one after the other.
        deadline = time.monotonic() + OPENING_SECONDS * (1 + len(self.businesses()))
        while time.monotonic() < deadline:
            if answers(HEALTH):
                return True
            time.sleep(POLL_SECONDS)
        return False


@dataclass
class Before:
    """The way back of one business."""

    version: str
    backup: str = ""


@dataclass
class Rollout:
    """What is on its way, or was the last time. ``before`` stays until the next version, for ``--go-back``."""

    target: str = ""  # empty when nothing is on its way
    before: dict[int, Before] = field(default_factory=dict)
    failed: list[int] = field(default_factory=list)  # they stay on the version they had
    busy_with: int = 0  # the business that is being updated, and how far it is
    step: str = ""


class NothingToDo(Machine):
    """``Updater`` only looks here: is this copy clean, is there something newer, and is there room."""

    def practice_copy_open(self) -> bool:
        return False


class ServerUpdater:
    def __init__(
        self,
        server: Server,
        versions: Versions,
        code: Path = CODE_DIR,
        source: str = GITHUB_SOURCE,
        report: Report = print,
    ) -> None:
        self.server, self.versions, self.code, self.report = server, versions, code, report
        self._looker = Updater(NothingToDo(), repo=code, data_dir=versions.root, source=source)
        self._file = versions.root / ROLLOUT_FILE
        self.rollout = self._read()

    # Looking

    def newer(self) -> Plan | None:
        """What GitHub has that the front desk, which comes last, hasn't got."""
        return self._looker.check()

    def next_wave(self) -> list[int]:
        """Empty when every business has it, or couldn't get it."""
        everyone = self.server.businesses()
        waiting = [each for each in everyone if not self._has_it(each) and each not in self.rollout.failed]
        room = len(waiting) - len(everyone)  # below zero once some had their turn
        for size in WAVES:
            room += size
            if room > 0:
                return waiting[:room]
        return waiting

    def _has_it(self, number: int) -> bool:
        return self.versions.of(number) == self.rollout.target

    # Updating

    def start(self, version: str) -> None:
        waiting = [str(each) for each in self.server.businesses() if self.versions.is_kept_closed(each)]
        if waiting:  # a new version would write over their way back
            raise UpdateStopped(
                f"Business {waiting[0]} still waits for its books. `cardlot-update --go-back {waiting[0]}` first."
            )
        self.report("Building the new version. Everyone can go on working…")
        self.server.build(version)
        self.rollout = Rollout(target=version)
        self._save()

    def do_wave(self) -> None:
        """If it fails at the very first one, the version itself is no good, and nobody else gets it."""
        wave = self.next_wave()
        nobody_yet = not any(self._has_it(each) for each in self.server.businesses())
        for number in wave:
            self.report(f"Updating business {number}…")
            problem = self._update_one(number)
            if problem and nobody_yet:
                self.rollout.target = ""
                self._save()
                raise UpdateFailed(f"Business {number}: {problem} Nobody else got this version.")
            if problem:
                self.report(f"Business {number} stays on the version it had: {problem}")
            else:
                nobody_yet = False
        if not self.next_wave():
            self._finish()

    def _update_one(self, number: int) -> str:
        """What went wrong, or nothing."""
        old = self.versions.of(number)
        self.rollout.before[number] = Before(old)
        self._now(number, CLOSING)
        self.server.close(number)
        try:
            self.rollout.before[number].backup = str(self.server.back_up(number))
        except UpdateFailed as failed:
            self._keep_old(number)
            return f"The backup failed. {failed}{self._open_again(number)}"
        self._now(number, OPENED)
        self.versions.use(number, self.rollout.target)
        if self.server.open(number):
            self._now(0)
            return ""
        return "The new version did not open." + self._put_back(number)

    def _put_back(self, number: int) -> str:
        """The version and the books from before. Answers what went wrong, or nothing."""
        before = self.rollout.before[number]
        self._now(number, GOING_BACK)
        self.versions.keep_closed(number)  # so nobody works in books that are about to be replaced
        self.server.close(number)
        self.versions.use(number, before.version)  # first: its own version puts the books back
        try:
            self.server.restore(number, Path(before.backup))
        except UpdateFailed as failed:
            self._failed(number)  # its way back is kept, to try again
            return (
                f" Its books could not be put back, so it is closed: {failed} The backup is {before.backup}. "
                f"`cardlot-update --go-back {number}` tries it again."
            )
        self.versions.may_open(number)
        self._keep_old(number)
        return self._open_again(number)

    def _keep_old(self, number: int) -> None:
        del self.rollout.before[number]
        self._failed(number)

    def _failed(self, number: int) -> None:
        self.rollout.failed = sorted({*self.rollout.failed, number})
        self._now(0)

    def _open_again(self, number: int) -> str:
        return "" if self.server.open(number) else f" It doesn't open: `journalctl -u cardlot@{number} -n 50` says why."

    def _finish(self) -> None:
        self.report("Every business had its turn. Now the front desk, which closes CARDLOT for a moment…")
        old, new = self.versions.of_desk(), self.rollout.target
        self.versions.use_at_desk(new)
        if not self.server.restart_desk() and not self._only_the_failed_are_closed():
            self.versions.use_at_desk(old)
            self.server.restart_desk()
            raise UpdateFailed(
                f"The front desk did not open with the new version, so it has the one from before. "
                f"`journalctl -u {SERVICE} -n 50` says why. Run this again to try once more."
            )
        changed = self._git("diff", "--name-only", f"HEAD..{new}", "--", SERVER_FILES)
        self._git("merge", "--ff-only", "--quiet", new)
        self.rollout.target = ""
        self._save()
        self._throw_old_away()
        if self.rollout.failed:
            names = ", ".join(map(str, self.rollout.failed))
            self.report(f"Done, but these stay on the version they had until the next one: {names}.")
        else:
            self.report("Done. Every business has the new version.")
        if changed.strip():
            self.report(SETUP_CHANGED)

    def _only_the_failed_are_closed(self) -> bool:
        """One that couldn't go back either must not keep the front desk on an old version for good."""
        return bool(self.rollout.failed) and all(
            self.server.open(each) for each in self.server.businesses() if each not in self.rollout.failed
        )

    # An update that was cut off, and going back

    def settle(self) -> None:
        number = self.rollout.busy_with
        if not number:
            return
        self.report(f"The last update was cut off at business {number}.")
        if self.versions.is_kept_closed(number):
            problem = self._put_back(number)
            if problem:
                raise UpdateFailed(f"Business {number}:{problem}")
            return
        if self.server.open(number):  # with whichever version it had by then
            if self.versions.of(number) == self.rollout.before[number].version:
                del self.rollout.before[number]
            self._now(0)
            return
        if self.rollout.step == CLOSING:
            raise UpdateFailed(f"It doesn't open now. `journalctl -u cardlot@{number} -n 50` says why.")
        raise UpdateFailed(
            f"It doesn't open now, and nothing was changed. `journalctl -u cardlot@{number} -n 50` says why. "
            f"`cardlot-update --go-back {number}` puts back its version and books from before: anything entered since "
            "is then gone from its books."
        )

    def go_back(self, number: int) -> None:
        if self.rollout.busy_with != number:
            self.settle()
        before = self.rollout.before.get(number)
        if before is None or not before.backup:
            raise UpdateStopped(f"There is no version from before to go back to for business {number}.")
        if not Path(before.backup).exists():
            raise UpdateStopped(f"The backup from before, {before.backup}, is gone. Nothing was changed.")
        problem = self._put_back(number)
        if problem:
            raise UpdateFailed(problem.strip())
        self.report(f"Business {number} has its version and books from before. It gets the next version again.")

    # Helpers

    def _git(self, *args: str) -> str:
        return run(["git", "-C", str(self.code), *args], self.code)

    def _now(self, number: int, step: str = "") -> None:
        self.rollout.busy_with, self.rollout.step = number, step
        self._save()

    def _throw_old_away(self) -> None:
        """Every version that nobody runs or may go back to, and its screens."""
        here = self.server.businesses()
        used = {self.versions.of_desk(), *(self.versions.of(each) for each in here)}
        used |= {before.version for before in self.rollout.before.values()}
        for link in (self.versions.root / BUSINESSES).glob("[1-9]*"):
            if link.name.isdigit() and int(link.name) not in here:
                link.unlink()
        for folder in self.versions.root.iterdir():
            if (folder / BUILT).exists() and folder.name != DESK and folder.name not in used:
                self._git("worktree", "remove", "--force", str(folder))
        kept = {file.name for each in used for file in (self.versions.folder(each) / "frontend/dist/assets").glob("*")}
        for file in (self.versions.root / SCREENS / "assets").glob("*"):
            if file.name not in kept:
                file.unlink()

    def _read(self) -> Rollout:
        try:
            said = json.loads(self._file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return Rollout()
        except ValueError as damaged:
            raise UpdateFailed(f"The note about the last update ({self._file}) can't be read.") from damaged
        said["before"] = {int(number): Before(**before) for number, before in said["before"].items()}
        return Rollout(**said)

    def _save(self) -> None:
        write_whole(self._file, json.dumps(asdict(self.rollout), indent=2))


def businesses_here(data_dir: Path = DATA_DIR) -> list[int]:
    """The numbers of every business with books, also one that doesn't open now. A folder that isn't there yet means a
    server without any."""
    return sorted(int(path.parent.name) for path in data_dir.glob("[1-9]*/cardlot.db") if path.parent.name.isdigit())


def one_step(updater: ServerUpdater, newest: bool, yes: Callable[[str], bool]) -> None:
    """The next thing to do, after asking once."""
    updater.settle()
    if newest or not updater.rollout.target:
        plan = updater.newer()
        if plan is None:
            print("CARDLOT is up to date.")
            return
        print(f"A newer version is ready, of {plan.new_date}:", *(f"  - {title}" for title in plan.changes), sep="\n")
        if not yes("Build it, and give it to the first business?"):
            return
        if plan.new_commit != updater.rollout.target:
            updater.start(plan.new_commit)
    else:
        wave = updater.next_wave()
        print(f"Version {updater.rollout.target[:SHORT]} is on its way.")
        if wave and not yes(f"Look first whether it works well. Give it to business {', '.join(map(str, wave))} too?"):
            return
    updater.do_wave()
    if updater.rollout.target:
        print(f"Next: business {', '.join(map(str, updater.next_wave()))}. Wait a day or so, then run this again.")


def _asked(question: str) -> bool:
    return input(f"{question} [y/N] ").strip().lower() in ("y", "yes")


def main() -> int:
    parser = argparse.ArgumentParser(prog="cardlot-update", description=__doc__.splitlines()[0])
    parser.add_argument("--newest", action="store_true", help="leave the version that is on its way for a newer one")
    parser.add_argument("--go-back", type=int, metavar="BUSINESS", help="its version and books from before")
    args = parser.parse_args()
    try:
        updater = ServerUpdater(OnlineServer(), Versions())
        if args.go_back is None:
            one_step(updater, args.newest, _asked)
        elif _asked(f"Anything business {args.go_back} entered since the update is lost. Go on?"):
            updater.go_back(args.go_back)
    except (UpdateFailed, UpdateStopped, BookkeepingError) as problem:
        print(f"The update stopped: {problem}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
