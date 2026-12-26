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
import fcntl
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Iterator
from contextlib import closing, contextmanager
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import NoReturn

from .front_desk.businesses import DESK_DIR, LIST_FILE, Businesses
from .front_desk.closing import DELETED
from .front_desk.versions import Versions
from .server_updater import DATA_DIR, MANAGE, businesses_here
from .services.backups import FILES_FOLDER, BackupPlan, count_contents, newest_good
from .services.restore import restore
from .services.update_steps import UpdateFailed, run
from .whole_files import write_whole

OFFSITE_DIR = Path("/var/lib/cardlot-offsite")  # root's
KEYS_DIR = Path("/var/lib/cardlot-key")
STATE_FILE, LOCK_FILE, BRINGING_BACK_FILE = "state.json", "lock", "bringing-back.json"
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
    forgotten: list[int] = field(default_factory=list)  # deleted businesses that left every copy


@dataclass
class BringingBack:
    """How far bringing back a lost server got. Gone when every business is back."""

    snapshot: str  # the same copy when it is done again, also when a newer one was sent meanwhile
    list_is_here: bool = False
    still_to_come: list[int] = field(default_factory=list)
    cut_off: bool = True  # until it got to the end, with or without problems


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

    def newest(self) -> str:
        """The id of the newest copy, or nothing."""
        return next(iter(self._newest_first()), "")

    def _newest_first(self) -> list[str]:
        found = json.loads(self._run("snapshots", "--json", "--host", HOST) or "[]")
        return [each["id"] for each in sorted(found, key=lambda each: datetime.fromisoformat(each["time"]))[::-1]]

    def forget(self, folders: list[Path], old_list: Path) -> None:
        """Takes ``folders`` out of every copy, and ``old_list`` out of all but the newest."""
        everywhere = [word for folder in folders for word in ("--exclude", str(folder))]
        self._run("rewrite", "--quiet", "--host", HOST, "--forget", *everywhere)
        if older := self._newest_first()[1:]:
            self._run("rewrite", "--quiet", "--forget", "--exclude", str(old_list), *older)
        self._run("prune", "--quiet")

    def bring(self, target: Path, only: Path | None = None, snapshot: str = "latest") -> None:
        """One copy, with its folders under ``target``."""
        what = ["--include", str(only)] if only else []
        self._run("restore", snapshot, "--quiet", "--host", HOST, "--target", str(target), *what)

    def _make_if_new(self) -> None:
        there = subprocess.run([self._command, "cat", "config", "--quiet"], capture_output=True, text=True)
        if there.returncode == 0:
            return
        if there.returncode != NEW_REPOSITORY_NEEDED and "wrong password" in there.stderr:
            raise OffsiteFailed("The password in offsite.env isn't the one these backups were locked with.")
        self._run("init", "--quiet")  # refuses if there is one already

    def _run(self, *args: str) -> str:
        try:
            done = subprocess.run([self._command, *args], capture_output=True, text=True)
        except OSError as missing:
            raise OffsiteFailed(f"restic could not be started ({missing}).") from missing
        if done.returncode != 0:
            said = " ".join((done.stderr or done.stdout).strip().splitlines()[-3:])
            raise OffsiteFailed(f"`restic {args[0]}` failed: {said}")
        return done.stdout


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
        with self._alone():
            left = self._bringing_back()
            if left is not None and left.cut_off:
                self._not_copied(
                    "Bringing the businesses back was cut off. Do `cardlot-offsite bring-back` again first."
                )
            here = businesses_here(self.data_dir)
            everyone = sorted({*here, *self._on_the_list(self.desk_dir / LIST_FILE)})
            if not everyone:  # a new server: an empty copy would be the newest one, and hide the real one
                self.report("There is no business on this server yet, so nothing was sent.")
                return
            problems = []
            for number in everyone:
                if number not in here:
                    problems.append(f"Business {number} has no books on this server any more.")
                    continue
                try:
                    self.manage(number, "backup", "")
                except UpdateFailed as failed:
                    problems.append(f"Business {number} was not backed up: {failed}")
            folders = [folder for number in everyone if (folder := self._backups_of(number)).is_dir()]
            if not folders:
                self._not_copied(" ".join([*problems, "There is no backup to send."]))
            try:
                self._copy_desk_list()
                started = _now()
                self.restic.send([self._desk_copy, *folders])
                self._note(copied_at=started)
                if left is None:  # or the copy it still has to come from gets another number
                    self._forget_deleted()
            except (OffsiteFailed, OSError, sqlite3.Error) as failed:
                problems.append(str(failed))
            if problems:
                self._not_copied(" ".join(problems))
            self._note(copy_problem="")
            self.report("Every business is copied.")

    def _forget_deleted(self) -> None:
        """Closing an account promises that everything goes (#587), so also what is in the older copies. By the front
        desk's own log, and never because a folder is gone: that can be a broken disk. The older lists go too, because
        they hold the logins. The newest one doesn't have those any more."""
        with closing(sqlite3.connect(self._desk_copy)) as desk:
            logged = desk.execute("SELECT object_id FROM audit_log WHERE action = ?", (DELETED,)).fetchall()
        done = self.state().forgotten
        gone = sorted({int(number) for (number,) in logged} - set(done))
        if gone:
            self.restic.forget([self.data_dir / str(number) for number in gone], self._desk_copy)
            self._note(forgotten=[*done, *gone])

    def _not_copied(self, problem: str) -> NoReturn:
        self._note(copy_problem=problem)
        raise OffsiteFailed(problem)

    def test_if_due(self) -> None:
        """Once a month, another business each time. After one that failed, every time until it works."""
        state = self.state()
        if state.test_problem or state.tested_at[:7] != _now()[:7]:
            self.test()

    def test(self) -> None:
        with self._alone():
            self._test()

    def _test(self) -> None:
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
        """A lost server. Who gets in stays the same: the list of logins and the businesses come from one copy. Done
        again, it brings only the businesses that didn't come back the first time."""
        with self._alone(), tempfile.TemporaryDirectory(dir=self.own_dir) as scratch:
            left = self._bringing_back()
            if left is None:
                if businesses_here(self.data_dir):
                    raise OffsiteFailed("There are businesses on this server already, so nothing was changed.")
                left = BringingBack(self.restic.newest())
            if not left.snapshot:
                raise OffsiteFailed("There is no copy at the other company, so nothing was changed.")
            brought = Path(scratch)
            self.report("Bringing the copy here…")
            self.restic.bring(brought, snapshot=left.snapshot)
            old_list = _under(brought, self._desk_copy)
            if not left.list_is_here:
                sent = (each.name for each in _under(brought, self.data_dir).glob("[1-9]*") if each.name.isdigit())
                left.still_to_come = sorted({*map(int, sent), *self._on_the_list(old_list)})
            if not left.still_to_come:
                raise OffsiteFailed("The newest copy holds no business, so nothing was changed.")
            left.cut_off = True
            self._remember(left)
            wanted = len(left.still_to_come)
            self._system("systemctl", "stop", "cardlot")
            try:
                problems = self._bring_everyone(left, brought, old_list)
            finally:
                self._system("systemctl", "start", "cardlot")
            left.cut_off = False
            self._remember(left)
        if problems:
            raise OffsiteFailed(" ".join([*problems, "The others are back. `cardlot-offsite bring-back` tries again."]))
        self.report(f"{wanted} businesses are back. Each has to connect eBay and the bank again.")

    def _bring_everyone(self, left: BringingBack, brought: Path, old_list: Path) -> list[str]:
        for number in left.still_to_come:  # or the front desk would open it empty
            self.versions.keep_closed(number)
        if not left.list_is_here:
            self.desk_dir.mkdir(mode=0o700, exist_ok=True)
            for old in self.desk_dir.glob(f"{LIST_FILE}*"):  # of the front desk that just started here, without anyone
                old.unlink()
            shutil.copyfile(old_list, self.desk_dir / LIST_FILE)
            self._system("chown", "-R", "cardlot-desk:cardlot-desk", str(self.desk_dir))
            left.list_is_here = True
            self._remember(left)
        problems = []
        for number in list(left.still_to_come):
            try:
                self._bring_one(number, brought)
            except (OffsiteFailed, UpdateFailed, OSError, shutil.Error) as failed:
                problems.append(f"Business {number} did not come back: {failed}")
                continue
            left.still_to_come.remove(number)
            self._remember(left)
            self.versions.may_open(number)
        return problems

    def _bring_one(self, number: int, brought: Path) -> None:
        self.report(f"Business {number}…")
        folder, sent = self.data_dir / str(number), _under(brought, self._backups_of(number))
        if sent.is_symlink() or not sent.is_dir():
            raise OffsiteFailed("it has no backups in the copy.")
        if folder.exists():  # from the time before. It stayed closed since, so nobody entered anything
            shutil.rmtree(folder)
        shutil.copytree(sent, folder / BACKUPS, ignore=_links)
        backup = newest_good(folder / BACKUPS)
        if backup is None:
            raise OffsiteFailed("it has no good backup in the copy.")
        # First as it is, so that everyone keeps their login there. Then the usual way, which also stops eBay listings
        # from going wrong over what was sold since (services/restore_pending.py).
        shutil.copyfile(backup.path, folder / "cardlot.db")
        (KEYS_DIR / str(number)).mkdir(mode=0o700, parents=True, exist_ok=True)
        self._system("chown", "-R", "cardlot:cardlot", str(folder), str(KEYS_DIR / str(number)))
        self.versions.use(number, self.versions.of_desk())
        self.manage(number, "restore", str(backup.path))

    @contextmanager
    def _alone(self) -> Iterator[None]:
        """The timer may start while someone brings a server back, and would send it half done."""
        self.own_dir.mkdir(exist_ok=True)
        self.own_dir.chmod(0o711)  # others can open only what is meant for them: the state
        with open(os.open(self.own_dir / LOCK_FILE, os.O_RDWR | os.O_CREAT, 0o600)) as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise OffsiteFailed("cardlot-offsite is busy already. Try again when it is done.") from None
            yield

    def _on_the_list(self, desk_list: Path) -> list[int]:
        """Every business that is open for people, by the front desk's list."""
        if not desk_list.exists():
            return []
        return [business.number for business in Businesses(desk_list.parent).open_ones()]

    def _bringing_back(self) -> BringingBack | None:
        file = self.own_dir / BRINGING_BACK_FILE
        return BringingBack(**json.loads(file.read_text(encoding="utf-8"))) if file.exists() else None

    def _remember(self, left: BringingBack) -> None:
        file = self.own_dir / BRINGING_BACK_FILE
        if left.still_to_come:
            write_whole(file, json.dumps(asdict(left), indent=2))
        else:
            file.unlink(missing_ok=True)

    def state(self) -> State:
        return read_state(self.own_dir)

    def _note(self, **what: object) -> None:
        write_whole(self.own_dir / STATE_FILE, json.dumps({**asdict(self.state()), **what}, indent=2))
        (self.own_dir / STATE_FILE).chmod(0o644)  # the front desk watches it (front_desk/watching.py)

    def _copy_desk_list(self) -> None:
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


def read_state(own_dir: Path = OFFSITE_DIR) -> State:
    """Empty when there is none, and when it can't be read."""
    try:
        return State(**json.loads((own_dir / STATE_FILE).read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        return State()


def _under(brought: Path, folder: Path) -> Path:
    """restic keeps the whole path of what it copied."""
    return brought / folder.relative_to("/")


def _links(folder: str, names: list[str]) -> list[str]:
    """Left out: root copies these, and a link in a business's folder could point at anything on the server."""
    return [name for name in names if (Path(folder) / name).is_symlink()]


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
