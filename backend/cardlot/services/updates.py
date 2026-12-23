"""Is a newer CARDLOT ready? (#257 part 1). Compares the version running with the newest claude/restructure-app on
GitHub, now and then, and lists what changed: the titles of the merged pull requests. Offline, it says nothing.
Only ever this repository and this branch: nothing sent from the browser picks either."""

from __future__ import annotations

import json
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..config import REPO_DIR

REPOSITORY = "Jessegangler/CARDLOT"
BRANCH = "claude/restructure-app"
ASK_EVERY_SECONDS = 60 * 60
TIMEOUT_SECONDS = 5
MAX_CHANGES = 30


@dataclass(frozen=True)
class Version:
    commit: str  # the full commit id
    date: str  # when it was made, ISO 8601, for "Version of December 22"


@dataclass(frozen=True)
class UpdateNews:
    running: Version | None  # None when this isn't a git copy, as on a test server
    newest: Version | None  # None while GitHub can't be reached
    newer: bool
    changes: list[str] = field(default_factory=list)  # titles of what was merged since, newest first


Fetch = Callable[[str], Any]


def github(path: str) -> Any:
    """GET https://api.github.com/<path>, as JSON. Public, so no token."""
    request = urllib.request.Request(
        f"https://api.github.com/{path}", headers={"Accept": "application/vnd.github+json", "User-Agent": "CARDLOT"}
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as answer:
        return json.loads(answer.read())


def running_version(repo: Path = REPO_DIR) -> Version | None:
    try:
        out = subprocess.run(
            ["git", "-C", str(repo), "log", "-1", "--format=%H %cI"],
            capture_output=True,
            text=True,
            timeout=TIMEOUT_SECONDS,
            check=True,
        ).stdout.split()
    except (OSError, subprocess.SubprocessError):
        return None
    return Version(out[0], out[1]) if len(out) == 2 else None


class UpdateChecker:
    """Asks GitHub at most once an hour; between times, the last answer."""

    def __init__(self, fetch: Fetch = github, running: Callable[[], Version | None] = running_version) -> None:
        self._fetch = fetch
        self._running = running
        self._lock = threading.Lock()
        self._asked_at = 0.0
        self._last: UpdateNews | None = None

    def news(self) -> UpdateNews:
        with self._lock:
            if self._last is None or time.monotonic() - self._asked_at >= ASK_EVERY_SECONDS:
                self._last = self._ask()
                self._asked_at = time.monotonic()
            return self._last

    def _ask(self) -> UpdateNews:
        running = self._running()
        try:
            head = self._fetch(f"repos/{REPOSITORY}/commits/{BRANCH}")
            newest = Version(head["sha"], head["commit"]["committer"]["date"])
            if running is None or running.commit == newest.commit:
                return UpdateNews(running, newest, newer=False)
            compared = self._fetch(f"repos/{REPOSITORY}/compare/{running.commit}...{newest.commit}")
        except (OSError, urllib.error.URLError, ValueError, KeyError, TypeError):
            return UpdateNews(running, None, newer=False)  # offline: say nothing
        if compared.get("ahead_by", 0) == 0:
            return UpdateNews(running, newest, newer=False)
        titles = [commit["commit"]["message"].splitlines()[0] for commit in compared.get("commits", [])]
        return UpdateNews(running, newest, newer=True, changes=list(reversed(titles))[:MAX_CHANGES])
