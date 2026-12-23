"""How an update asked for with the button is going (#257), so that the page can say it: the step it is on, then how it
ended. Written by cardlot/updater.py and read by both that program and the server, because each is closed for a while.
It sits inside ``.git``, next to the step file, so git never sees it. Standard library only, as in update_steps.py."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

NOTE_FILE = "cardlot-update-note.json"
STARTING, RUNNING, DONE = "starting", "running", "done"
# The program writes its first step within seconds. An update itself can take long, on a slow connection.
STARTS_WITHIN = timedelta(minutes=1)
TAKES_AT_MOST = timedelta(minutes=30)
CUT_OFF = "The last update was cut off before it changed anything."

Report = Callable[[str], None]


@dataclass(frozen=True)
class Note:
    state: str
    step: str
    updated: bool
    message: str
    at: str  # ISO 8601: when this was written

    @property
    def under_way(self) -> bool:
        longest = {STARTING: STARTS_WITHIN, RUNNING: TAKES_AT_MOST}.get(self.state)
        return longest is not None and datetime.now(UTC) - datetime.fromisoformat(self.at) < longest


def starting(file: Path) -> None:
    _write(file, STARTING, step="Starting…")


def step(file: Path, words: str) -> None:
    _write(file, RUNNING, step=words)


def done(file: Path, updated: bool, message: str) -> None:
    _write(file, DONE, updated=updated, message=message)


def cut_off(file: Path, message: str) -> None:
    """CARDLOT is starting, so an update that still says it is under way was cut off."""
    note = read(file)
    if note is not None and note.state != DONE:
        done(file, False, message or CUT_OFF)


def read(file: Path) -> Note | None:
    try:
        return Note(**json.loads(file.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        return None  # none, or being written this moment


def forget(file: Path) -> None:
    file.unlink(missing_ok=True)


def as_json(note: Note | None) -> dict | None:
    return asdict(note) if note else None


def _write(file: Path, state: str, *, step: str = "", updated: bool = False, message: str = "") -> None:
    note = Note(state, step, updated, message, datetime.now(UTC).isoformat())
    file.write_text(json.dumps(asdict(note)), encoding="utf-8")
