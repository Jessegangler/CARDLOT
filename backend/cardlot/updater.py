"""Update CARDLOT on a Windows PC (#257): run by scripts/update-cardlot.bat, a double-click.

    python -m cardlot.updater                     check, ask once, then update (or go back if anything fails)
    python -m cardlot.updater --finish-or-go-back  only go back after an update that was cut off (start-cardlot.bat)
    python -m cardlot.updater --from-page          "Update CARDLOT" in the app: the same steps, shown on that page

The steps themselves are in services/update_steps.py and are not Windows-only. This file holds the Windows parts:
closing and opening the two CARDLOT windows, backing up and installing with this PC's tools. It uses the standard
library only, so pip can replace packages while it runs.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .config import REPO_DIR
from .services import update_note
from .services.update_note import NOTE_FILE
from .services.update_steps import Machine, Outcome, UpdateFailed, Updater, UpdateStopped, run

BACKEND_DIR = REPO_DIR / "backend"
FRONTEND_DIR = REPO_DIR / "frontend"
START_SCRIPT = REPO_DIR / "scripts" / "start-cardlot.bat"
# Set while this program opens CARDLOT, so start-cardlot.bat doesn't take the running update for one that was cut off.
UPDATE_RUNNING = "CARDLOT_UPDATE_RUNNING"
# Set too when the button in the app asked for it: its page is still open, so start-cardlot.bat opens no second one.
FROM_PAGE = "CARDLOT_UPDATE_FROM_PAGE"

BACKEND_HEALTH = "http://localhost:8000/api/health"
FRONTEND_PAGE = "http://localhost:5173/"
PRACTICE_HEALTH = "http://localhost:8200/api/health"
# What start-cardlot.bat puts in the command line of its two windows. The practice copy's use other ports.
BACKEND_WINDOW = "-m uvicorn cardlot.api:app --port 8000"
FRONTEND_WINDOW = "npm run dev"
PRACTICE_FRONTEND_WINDOW = "--port 5273"

# While CARDLOT is closed, this program tells the page which step it is on (frontend/src/features/update/updateApi.ts).
STEP_ADDRESS = ("127.0.0.1", 8001)
CARDLOT_PAGE = "http://localhost:5173"

ANSWER_WAIT_SECONDS = 180  # the first start after an update also upgrades the database
CLOSE_WAIT_SECONDS = 20
POLL_SECONDS = 2
ASK_TIMEOUT_SECONDS = 3
SAVED_PREFIX = "Saved "
BACKUP_SUFFIX = ".db"
YES = ("y", "yes")


def answers(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=ASK_TIMEOUT_SECONDS) as answer:
            return answer.status == 200
    except (OSError, urllib.error.URLError, ValueError):
        return False


def cardlot_windows(processes: Iterable[dict], repo: Path = REPO_DIR) -> list[int]:
    """The process ids of the two windows start-cardlot.bat opened for this copy of CARDLOT: cmd.exe, whose command
    line names this repo and the backend or the website. Never the practice copy's, and never another copy's."""
    folder = str(repo).lower().rstrip("\\/") + "\\"  # so C:\CARDLOT never matches C:\CARDLOT2
    found = []
    for process in processes:
        line = (process.get("CommandLine") or "").lower()
        if folder not in line:
            continue
        backend = BACKEND_WINDOW in line
        website = FRONTEND_WINDOW in line and PRACTICE_FRONTEND_WINDOW not in line
        if backend or website:
            found.append(int(process["ProcessId"]))
    return found


def backup_named_in(said: str) -> Path | None:
    """The backup file in what `cardlot.manage backup` said: "Saved <file>." (and maybe why the second copy failed)."""
    for line in said.splitlines():
        if line.startswith(SAVED_PREFIX) and BACKUP_SUFFIX in line:
            return Path(line[len(SAVED_PREFIX) : line.index(BACKUP_SUFFIX) + len(BACKUP_SUFFIX)])
    return None


class WindowsPc(Machine):
    """CARDLOT as scripts/start-cardlot.bat runs it: a backend window and a website window."""

    def stop_cardlot(self) -> None:
        for process_id in cardlot_windows(self._command_windows()):
            # /T takes the server started in that window too. Already gone is fine.
            subprocess.run(["taskkill", "/PID", str(process_id), "/T", "/F"], capture_output=True)
        deadline = time.monotonic() + CLOSE_WAIT_SECONDS
        while (answers(BACKEND_HEALTH) or answers(FRONTEND_PAGE)) and time.monotonic() < deadline:
            time.sleep(POLL_SECONDS)

    def start_cardlot(self) -> None:
        subprocess.Popen(["cmd", "/c", str(START_SCRIPT)], cwd=REPO_DIR, env={**os.environ, UPDATE_RUNNING: "on"})

    def cardlot_answers(self) -> bool:
        deadline = time.monotonic() + ANSWER_WAIT_SECONDS
        while time.monotonic() < deadline:
            if answers(BACKEND_HEALTH) and answers(FRONTEND_PAGE):
                return True
            time.sleep(POLL_SECONDS)
        return False

    def practice_copy_open(self) -> bool:
        return answers(PRACTICE_HEALTH)

    def back_up(self) -> Path:
        done = subprocess.run(
            [sys.executable, "-m", "cardlot.manage", "backup"],
            cwd=BACKEND_DIR,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        # A missing second folder fails the command, but the checked backup on this PC was made: that one counts.
        backup = backup_named_in(done.stdout + "\n" + done.stderr)
        if backup is None or not backup.exists():
            raise UpdateFailed((done.stderr or done.stdout).strip() or "The backup was not made.")
        return backup

    def restore(self, backup: Path) -> None:
        run([sys.executable, "-m", "cardlot.manage", "restore", str(backup)], BACKEND_DIR)

    def install_backend(self) -> None:
        run([sys.executable, "-m", "pip", "install", "--quiet", "-e", "."], BACKEND_DIR)

    def install_frontend(self) -> None:
        npm = shutil.which("npm")
        if npm is None:
            raise UpdateFailed("npm was not found on this PC.")
        run([npm, "ci", "--no-audit", "--no-fund"], FRONTEND_DIR)

    def opened_by_start_script(self) -> bool:
        """Only what start-cardlot.bat opened can be closed and opened again by this program."""
        return os.name == "nt" and bool(cardlot_windows(self._command_windows()))

    def open_updater(self) -> None:
        """Start this program next to CARDLOT, without a window. It goes through a cmd that ends at once: closing
        CARDLOT closes everything its windows started, and this program must not count as one of those."""
        environment = {name: value for name, value in os.environ.items() if name != UPDATE_RUNNING}
        subprocess.Popen(
            ["cmd", "/c", "start", "", "/b", sys.executable, "-m", "cardlot.updater", "--from-page"],
            cwd=BACKEND_DIR,
            env={**environment, FROM_PAGE: "on"},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )

    def _command_windows(self) -> list[dict]:
        listing = run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "Get-CimInstance Win32_Process -Filter \"Name='cmd.exe'\" | "
                "Select-Object ProcessId,CommandLine | ConvertTo-Json",
            ],
            REPO_DIR,
        ).strip()
        if not listing:
            return []
        found = json.loads(listing)
        return found if isinstance(found, list) else [found]


def update_now(updater: Updater) -> int:
    left = updater.finish_or_go_back(open_again=True)
    if left is not None:
        print(left.message)
        return 0 if left.updated else 1
    try:
        plan = updater.check()
    except UpdateStopped as stopped:
        print(stopped)
        return 1
    if plan is None:
        print("CARDLOT is already the newest version. Nothing to do.")
        return 0
    print(f"A newer version of CARDLOT is ready: the version of {plan.new_date}. What changed:")
    for title in plan.changes:
        print(f"  - {title}")
    print()
    print("Updating saves a backup first, closes CARDLOT, updates it and opens it again. It takes a few minutes, and")
    print("your cards and books stay as they are. If anything goes wrong, the version you have now comes back.")
    print("Typing that isn't saved yet will be lost, and anyone using CARDLOT on this PC is cut off until it's back.")
    print("Don't update during a card show or a Whatnot stream, or while an import or a backup is running.")
    if input("Update now? Type Y and press Enter: ").strip().lower() not in YES:
        print("Nothing was changed.")
        return 0
    outcome = updater.update(plan)
    print(outcome.message)
    return 0 if outcome.updated else 1


def show_steps_on(note: Path) -> None:
    """Answer the page that waits for CARDLOT with the note about this update, and nothing else."""

    class Steps(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 (the name http.server asks for)
            said = json.dumps(update_note.as_json(update_note.read(note))).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", CARDLOT_PAGE)
            self.send_header("Content-Length", str(len(said)))
            self.end_headers()
            self.wfile.write(said)

        def log_message(self, *_: object) -> None:
            """There is no window to log to."""

    try:
        server = ThreadingHTTPServer(STEP_ADDRESS, Steps)
    except OSError:
        return  # the address is taken: the update goes on, and the page says only that it is busy
    threading.Thread(target=server.serve_forever, daemon=True).start()


def update_from_page(updater: Updater) -> int:
    """What the button in the app started. Nobody sees a window, so whatever happens ends up in the note, and even a
    mistake in this program puts the old version back."""
    note = updater.git_dir() / NOTE_FILE

    def report(step: str) -> None:
        update_note.step(note, step)

    report("Checking…")
    try:
        outcome = _update_without_asking(updater, report)
    except Exception as crash:  # noqa: BLE001 (CARDLOT may be closed now, and it has to open again)
        try:
            back = updater.finish_or_go_back(open_again=True)
        except Exception as worse:  # noqa: BLE001
            back = Outcome(False, f"Going back failed too ({worse}). Ask for help before using CARDLOT.")
        outcome = Outcome(False, f"The update stopped: {crash}. {back.message if back else ''}".strip())
    update_note.done(note, outcome.updated, outcome.message)
    return 0 if outcome.updated else 1


def _update_without_asking(updater: Updater, report: update_note.Report) -> Outcome:
    left = updater.finish_or_go_back(open_again=True)
    if left is not None:
        return left
    try:
        plan = updater.check()  # again: minutes may have passed since the page asked
    except UpdateStopped as stopped:
        return Outcome(False, str(stopped))
    if plan is None:
        return Outcome(False, "CARDLOT is already the newest version.")
    return updater.update(plan, report)


def this_pc() -> Updater:
    return Updater(WindowsPc(), data_dir=Path(os.environ.get("CARDLOT_DATA_DIR", "data")).resolve())


def main(argv: list[str]) -> int:
    updater = this_pc()
    try:
        if "--from-page" in argv:
            show_steps_on(updater.git_dir() / NOTE_FILE)
            return update_from_page(updater)
        if "--finish-or-go-back" in argv:
            if os.environ.get(UPDATE_RUNNING):
                return 0
            outcome = updater.finish_or_go_back(open_again=False)
            if outcome is not None:
                print(outcome.message)
            update_note.cut_off(updater.git_dir() / NOTE_FILE, outcome.message if outcome else "")
            return 0
        return update_now(updater)
    except UpdateFailed as failed:
        print(f"The update stopped: {failed}")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
