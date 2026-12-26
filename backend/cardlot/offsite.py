"""A copy of every business's backups at another company than the server's (#445, docs/ONLINE.md): run by
`cardlot-offsite`, as root.

    cardlot-offsite copy          a new backup of every business, sent there. A timer does this four times a day
    cardlot-offsite test          bring one business's backup back in a scratch folder. Each month by itself
    cardlot-offsite status        when these last worked
    cardlot-offsite bring-back    on a new, empty server: every business, from the newest copy

restic (https://restic.net) does the sending. It locks everything on the server with a password before it goes, so the
other company can't read it, and sends only what changed. Without that password nothing can be brought back.

The keys of the eBay and bank sign-ins and of the second steps are left out, as in every backup of CARDLOT's.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from contextlib import closing
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path

from .front_desk.businesses import DESK_DIR, LIST_FILE
from .front_desk.versions import Versions
from .server_updater import DATA_DIR, MANAGE, businesses_here
from .services.backups import FILES_FOLDER, BackupPlan, count_contents, newest_good
from .services.restore import restore
from .services.update_steps import UpdateFailed, run
from .whole_files import write_whole

OFFSITE_DIR = Path("/var/lib/cardlot-offsite")  # only root's
KEYS_DIR = Path("/var/lib/cardlot-key")
STATE_FILE = "state.json"
BACKUPS = "backups"
HOST = "cardlot"  # not the server's own name: a new server has another one, and must find these
KEPT = ("--keep-last", "4", "--keep-daily", "14", "--keep-monthly", "12")  # as long as the backups on the server
NEW_REPOSITORY_NEEDED = 10  # restic's own exit code since 0.17; older ones say 1

Report = Callable[[str], None]


class OffsiteFailed(Exception):
    """The message is for the person."""


@dataclass
class State:
    """What went well last, and what is wrong now. Times are ISO 8601."""

    copied_at: str = ""
    copy_problem: str = ""
    tested_at: str = ""
    tested_business: int = 0
    test_seconds: int = 0  # how long bringing that one back took
    test_problem: str = ""


class Restic:
    """Its place, password and keys come from /etc/cardlot/offsite.env, as restic's own settings."""

    def __init__(self, command: str = "restic") -> None:
        self._command = command

    def send(self, folders: list[Path]) -> None:
        self._make_if_new()
        self._run("backup", "--quiet", "--host", HOST, "--exclude", "*.cardlot-part", *map(str, folders))
        self._run("forget", "--quiet", "--host", HOST, "--group-by", "host", *KEPT, "--prune")

    def check(self) -> None:
        self._run("check", "--quiet")

    def bring(self, target: Path, only: Path | None = None) -> None:
        """The newest copy, with its folders under ``target``."""
        what = ["--include", str(only)] if only else []
        self._run("restore", "latest", "--quiet", "--host", HOST, "--target", str(target), *what)

    def _make_if_new(self) -> None:
        there = subprocess.run([self._command, "cat", "config", "--quiet"], capture_output=True, text=True)
        if there.returncode == 0:
            return
        if there.returncode != NEW_REPOSITORY_NEEDED and "wrong password" in there.stderr:
            raise OffsiteFailed("The password in offsite.env isn't the one these backups were locked with.")
        self._run("init", "--quiet")  # refuses if there is one already

    def _run(self, *args: str) -> None:
        try:
            done = subprocess.run([self._command, *args], capture_output=True, text=True)
        except OSError as missing:
            raise OffsiteFailed(f"restic could not be started ({missing}).") from missing
        if done.returncode != 0:
            said = " ".join((done.stderr or done.stdout).strip().splitlines()[-3:])
            raise OffsiteFailed(f"`restic {args[0]}` failed: {said}")


class Offsite:
    def __init__(
        self,
        restic: Restic,
        versions: Versions,
        manage: Callable[[int, str, str], None],
        data_dir: Path = DATA_DIR,
        desk_dir: Path = DESK_DIR,
        own_dir: Path = OFFSITE_DIR,
        report: Report = print,
    ) -> None:
        """``manage`` runs CARDLOT's own command for one business, with one argument or an empty one."""
        self.restic, self.versions, self.manage, self.report = restic, versions, manage, report
        self.data_dir, self.desk_dir, self.own_dir = data_dir, desk_dir, own_dir
        self._desk_copy = own_dir / LIST_FILE

    def copy(self) -> None:
        """One business that can't be backed up now doesn't hold up the others: its older backups go along."""
        problems = []
        for number in businesses_here(self.data_dir):
            try:
                self.manage(number, "backup", "")
            except UpdateFailed as failed:
                problems.append(f"Business {number} was not backed up: {failed}")
        try:
            self._copy_desk_list()
            folders = [self._backups_of(number) for number in businesses_here(self.data_dir)]
            started = _now()
            self.restic.send([self._desk_copy, *(folder for folder in folders if folder.is_dir())])
            self._note(copied_at=started)
        except (OffsiteFailed, OSError, sqlite3.Error) as failed:
            problems.append(str(failed))
        self._note(copy_problem=" ".join(problems))
        if problems:
            raise OffsiteFailed(" ".join(problems))
        self.report("Every business is copied.")

    def test_if_due(self) -> None:
        """Once a month, another business each time. After one that failed, every time until it works."""
        state = self.state()
        if state.test_problem or state.tested_at[:7] != _now()[:7]:
            self.test()

    def test(self) -> None:
        here = businesses_here(self.data_dir)
        if not here:
            return
        after = self.state().tested_business
        number = next((each for each in here if each > after), here[0])
        started = time.monotonic()
        try:
            self.restic.check()
            self._try_one(number)
        except Exception as failed:  # whatever it is: a backup that can't be opened is what this looks for
            self._note(test_problem=f"Business {number} could not be brought back: {failed}")
            raise OffsiteFailed(self.state().test_problem) from failed
        seconds = round(time.monotonic() - started)
        self._note(tested_at=_now(), tested_business=number, test_seconds=seconds, test_problem="")
        self.report(f"Business {number} came back whole, in {seconds} seconds.")

    def _try_one(self, number: int) -> None:
        self.own_dir.mkdir(mode=0o700, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=self.own_dir) as scratch:  # someone's books, so gone right after
            brought = Path(scratch) / "brought"
            self.restic.bring(brought, self._backups_of(number))
            folder = _under(brought, self._backups_of(number))
            backup = newest_good(folder)
            if backup is None:
                raise OffsiteFailed("there is no good backup in the copy.")
            books = Path(scratch) / "books"
            plan = BackupPlan(f"sqlite:///{books / 'cardlot.db'}", books / "files", books / BACKUPS)
            contents = restore(plan, backup.path).contents
            here = self._backups_of(number) / backup.path.name
            if here.exists() and count_contents(here) != contents:
                raise OffsiteFailed("it holds fewer cards or entries than the same backup on the server.")
            # What was on the server when it was copied. A photo added since isn't missing.
            copied_at = datetime.fromisoformat(self.state().copied_at).timestamp()
            missing = _files_of(here.parent / FILES_FOLDER, copied_at) - _files_of(books / "files")
            if missing:
                raise OffsiteFailed(f"{len(missing)} photos or papers are missing.")

    def bring_back(self) -> None:
        """A lost server. Who gets in stays the same: the list of logins and the businesses come from one copy."""
        if businesses_here(self.data_dir):
            raise OffsiteFailed("There are businesses on this server already, so nothing was changed.")
        self.own_dir.mkdir(mode=0o700, exist_ok=True)
        self._system("systemctl", "stop", "cardlot")
        with tempfile.TemporaryDirectory(dir=self.own_dir) as scratch:
            brought = Path(scratch)
            self.report("Bringing the copy here…")
            self.restic.bring(brought)
            self.desk_dir.mkdir(mode=0o700, exist_ok=True)
            for old in self.desk_dir.glob(f"{LIST_FILE}*"):  # of the front desk that just started here, without anyone
                old.unlink()
            shutil.copyfile(_under(brought, self._desk_copy), self.desk_dir / LIST_FILE)
            self._system("chown", "-R", "cardlot-desk:cardlot-desk", str(self.desk_dir))
            numbers = sorted(int(each.name) for each in _under(brought, self.data_dir).glob("[1-9]*"))
            problems = [problem for number in numbers if (problem := self._bring_one(number, brought))]
        self._system("systemctl", "start", "cardlot")
        if problems:
            raise OffsiteFailed(" ".join(problems))
        self.report(f"{len(numbers)} businesses are back. Each has to connect eBay and the bank again.")

    def _bring_one(self, number: int, brought: Path) -> str:
        """What went wrong, or nothing."""
        self.report(f"Business {number}…")
        folder = self.data_dir / str(number)
        shutil.copytree(_under(brought, self._backups_of(number)), folder / BACKUPS)
        backup = newest_good(folder / BACKUPS)
        if backup is None:
            return f"Business {number} has no good backup in the copy."
        # First as it is, so that everyone keeps their login there. Then the usual way, which also stops eBay listings
        # from going wrong over what was sold since (services/restore_pending.py).
        shutil.copyfile(backup.path, folder / "cardlot.db")
        (KEYS_DIR / str(number)).mkdir(mode=0o700, parents=True, exist_ok=True)
        self._system("chown", "-R", "cardlot:cardlot", str(folder), str(KEYS_DIR / str(number)))
        self.versions.use(number, self.versions.of_desk())
        try:
            self.manage(number, "restore", str(backup.path))
        except UpdateFailed as failed:
            return f"Business {number} did not come back: {failed}"
        return ""

    def state(self) -> State:
        try:
            return State(**json.loads((self.own_dir / STATE_FILE).read_text(encoding="utf-8")))
        except (OSError, ValueError, TypeError):
            return State()

    def _note(self, **what: object) -> None:
        write_whole(self.own_dir / STATE_FILE, json.dumps({**asdict(self.state()), **what}, indent=2))

    def _copy_desk_list(self) -> None:
        self.own_dir.mkdir(mode=0o700, exist_ok=True)
        self._desk_copy.unlink(missing_ok=True)
        with (
            closing(sqlite3.connect(self.desk_dir / LIST_FILE)) as desk,
            closing(sqlite3.connect(self._desk_copy)) as copy,
        ):
            desk.backup(copy)

    def _backups_of(self, number: int) -> Path:
        return self.data_dir / str(number) / BACKUPS

    def _system(self, *command: str) -> None:
        run(list(command), Path("/"))


def _under(brought: Path, folder: Path) -> Path:
    """restic keeps the whole path of what it copied."""
    return brought / folder.relative_to("/")


def _files_of(folder: Path, until: float = float("inf")) -> set[tuple[Path, int]]:
    files = ((file, file.stat()) for file in folder.rglob("*") if file.is_file())
    return {(file.relative_to(folder), about.st_size) for file, about in files if about.st_ctime <= until}


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _manage(number: int, command: str, about: str) -> None:
    run([MANAGE, str(number), command, *filter(None, [about])], Path("/"))


def main() -> int:
    parser = argparse.ArgumentParser(prog="cardlot-offsite", description=__doc__.splitlines()[0])
    parser.add_argument("what", choices=("copy", "test", "status", "bring-back"))
    what = parser.parse_args().what
    offsite = Offsite(Restic(), Versions(), _manage)
    try:
        if what == "status":
            print(*(f"{name}: {value}" for name, value in asdict(offsite.state()).items()), sep="\n")
        elif what == "test":
            offsite.test()
        elif what == "bring-back":
            offsite.bring_back()
        else:
            offsite.copy()
            offsite.test_if_due()
    except (OffsiteFailed, UpdateFailed) as problem:
        print(f"That went wrong: {problem}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
