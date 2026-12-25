"""Update CARDLOT on a server (#81, docs/ONLINE.md): run by `cardlot-update`, as root.

    python -m cardlot.server_updater              check, ask once, then update (or go back if anything fails)
    python -m cardlot.server_updater --go-back    undo an update that was cut off, also what was entered since

The steps are the ones of the Windows PC (services/update_steps.py). Here CARDLOT is a system service, and the screens
are built once instead of served from their source, so every change to them means building again.

An update that was cut off, such as by a lost connection, is settled when this is run again, maybe days later. So the
service doesn't open while the code or the books are half done (``KEEP_CLOSED``), and once the new version was opened,
people may have worked in it: then going back, which puts the old books back, takes ``--go-back``.

Like ``updater.py``, this uses the standard library only.
"""

from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

from .config import REPO_DIR
from .services.update_steps import Machine, Outcome, Step, UpdateFailed, Updater, run
from .updater import (
    ANSWER_WAIT_SECONDS,
    BACKEND_DIR,
    FRONTEND_DIR,
    POLL_SECONDS,
    answers,
    backup_named_in,
    update_now,
)

SERVICE = "cardlot"
HEALTH = "http://127.0.0.1:8000/api/health"
DATA_DIR = Path("/var/lib/cardlot")
MANAGE = "cardlot-manage"  # runs CARDLOT's commands as its own user, with the server's settings
SERVER_FILES = "scripts/server/"
KEEP_CLOSED = REPO_DIR / ".git" / "cardlot-keep-closed"  # cardlot.service doesn't start while this file is there
GO_BACK = "--go-back"
SETUP_CHANGED = (
    "The server's own files changed too. Run scripts/server/setup.sh again, with the same web address and time zone."
)


class OnlineServer(Machine):
    """CARDLOT as scripts/server/setup.sh set it up."""

    def stop_cardlot(self) -> None:
        run(["systemctl", "stop", SERVICE], REPO_DIR)
        KEEP_CLOSED.touch()

    def start_cardlot(self) -> None:
        KEEP_CLOSED.unlink(missing_ok=True)
        # A service that can't start says so here, but whether CARDLOT opened is for cardlot_answers to tell.
        subprocess.run(["systemctl", "restart", SERVICE], capture_output=True)

    def cardlot_answers(self) -> bool:
        deadline = time.monotonic() + ANSWER_WAIT_SECONDS
        while time.monotonic() < deadline:
            if answers(HEALTH):
                return True
            time.sleep(POLL_SECONDS)
        return False

    def practice_copy_open(self) -> bool:
        return False  # there is none on a server

    def back_up(self) -> Path:
        done = subprocess.run([MANAGE, "backup"], capture_output=True, text=True)
        # As on a PC: a second folder that is missing fails the command, but the checked backup here was made.
        backup = backup_named_in(done.stdout + "\n" + done.stderr)
        if backup is None or not backup.exists():
            raise UpdateFailed((done.stderr or done.stdout).strip() or "The backup was not made.")
        return backup

    def restore(self, backup: Path) -> None:
        run([MANAGE, "restore", str(backup)], REPO_DIR)

    def install_backend(self) -> None:
        run([sys.executable, "-m", "pip", "install", "--quiet", "-e", "."], BACKEND_DIR)

    def install_frontend(self) -> None:
        run(["npm", "ci", "--no-audit", "--no-fund"], FRONTEND_DIR)
        run(["npm", "run", "build"], FRONTEND_DIR)


class OnlineUpdater(Updater):
    go_back_anyway = False

    def finish_or_go_back(self, open_again: bool) -> Outcome | None:
        """As on a PC, but never undo a version that people may have worked in, unless asked to."""
        progress = self._read()
        opened = progress is not None and progress.step == Step.STARTING and not KEEP_CLOSED.exists()
        if not opened or self.go_back_anyway:
            return super().finish_or_go_back(open_again)
        if not self.machine.cardlot_answers():
            raise UpdateFailed(
                "The last one was cut off just after the new version was opened, and CARDLOT doesn't answer now. "
                f"Nothing was changed. `journalctl -u {SERVICE} -n 50` says why. `cardlot-update {GO_BACK}` puts back "
                "the version and the books from before it: anything entered since is then gone from the books."
            )
        self._forget()
        return Outcome(True, "The last update was cut off, but it had worked. Run this again to look for a newer one.")


def this_server() -> OnlineUpdater:
    return OnlineUpdater(
        OnlineServer(), data_dir=DATA_DIR, frontend_needs="frontend/", opened_with=f"systemctl start {SERVICE}"
    )


def main() -> int:
    try:
        before = _server_files_version()
        updater = this_server()
        updater.go_back_anyway = GO_BACK in sys.argv[1:]
        ended = update_now(updater)
        if KEEP_CLOSED.exists():
            print(f"CARDLOT stays closed. To open it anyway: rm {KEEP_CLOSED} && systemctl start {SERVICE}")
        if _server_files_version() != before:
            print(SETUP_CHANGED)
        return ended
    except UpdateFailed as failed:
        print(f"The update stopped: {failed}")
        return 1


def _server_files_version() -> str:
    """Git's own fingerprint of the folder; empty for a version from before it was there."""
    try:
        return run(["git", "rev-parse", "--verify", "--quiet", f"HEAD:{SERVER_FILES.rstrip('/')}"], REPO_DIR).strip()
    except UpdateFailed:
        return ""


if __name__ == "__main__":
    sys.exit(main())
