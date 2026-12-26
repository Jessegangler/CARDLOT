"""Whether everything on this server works, for whoever keeps CARDLOT running (#445). Once a minute the desk asks each
business how it goes (services/how_it_goes.py), and looks at the disk, the certificate and the copy of the backups.

A small program at another company asks for the answer every few minutes and sends a message when something is wrong
(watcher/). It gets the numbers of businesses and what is wrong, never their names. The names and the rest are in
``cardlot-desk health``, on the server only.
"""

from __future__ import annotations

import hmac
import logging
import shutil
import socket
import ssl
import threading
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from ..errors import BookkeepingError, NotFound
from ..offsite import OFFSITE_DIR, State, read_state
from ..troubles import Troubles
from .businesses import Business, Businesses, Server
from .versions import Versions

LOOK_EVERY_SECONDS = 60
CERTIFICATE_EVERY_SECONDS = 3600
TOO_LONG_AGO = timedelta(minutes=10)  # for the look itself
OLDEST_BACKUP = timedelta(days=2)
OLDEST_COPY = timedelta(days=1)
ERRORS_COUNT_FOR = timedelta(days=1)
LEAST_FREE = 0.15  # of the disk
CERTIFICATE_LEFT = timedelta(days=10)  # Caddy gets a new one long before this
HOW_IT_GOES = "how-it-goes"
HTTPS_PORT = 443

logger = logging.getLogger("uvicorn.error")


@dataclass(frozen=True)
class Problem:
    """Its words stay the same while it lasts: the watcher takes other words for another problem."""

    text: str
    shuts_out: bool = False  # someone can't work in CARDLOT now


@dataclass
class Looked:
    at: datetime
    problems: list[Problem] = field(default_factory=list)


class Watch:
    def __init__(
        self,
        businesses: Businesses,
        server: Server,
        desk_dir: Path,
        address: str,
        troubles: Troubles,
        offsite_dir: Path = OFFSITE_DIR,
        certificate_ends: Callable[[str], datetime | None] | None = None,
    ) -> None:
        self._businesses, self._server, self._desk_dir = businesses, server, desk_dir
        self._address, self._troubles, self._offsite_dir = address, troubles, offsite_dir
        self._certificate_ends = certificate_ends or certificate_ends_at
        self._certificate: tuple[float, list[Problem]] | None = None
        self._looked = Looked(datetime.now(UTC))
        self._support_until: dict[int, datetime] = {}

    def now(self) -> dict[str, Any]:
        """For the watcher."""
        problems = self._looked.problems
        if datetime.now(UTC) - self._looked.at > TOO_LONG_AGO:
            problems = [Problem("The front desk stopped looking whether everything works.")]
        return {"problems": [asdict(problem) for problem in problems]}

    def lets_support_in(self, number: int) -> bool:
        """As of the last look. The business itself decides when they come in."""
        ends_at = self._support_until.get(number)
        return ends_at is not None and ends_at > datetime.now(UTC)

    def look(self) -> None:
        now = datetime.now(UTC)
        problems = [problem for each in self._businesses.open_ones() for problem in self._of_business(each, now)]
        if any(now - trouble.last_at < ERRORS_COUNT_FOR for trouble in self._troubles.errors()):
            problems.append(Problem("The front desk had errors. `journalctl -u cardlot` has them."))
        disk = shutil.disk_usage(self._desk_dir)
        if disk.free < LEAST_FREE * disk.total:
            problems.append(Problem("The server's disk is almost full."))
        self._looked = Looked(now, [*problems, *self._of_certificate(now), *self._of_copy(now)])

    def _of_business(self, business: Business, now: datetime) -> list[Problem]:
        name = f"Business {business.number}"
        try:
            said = self._server.ask(business.number, HOW_IT_GOES, {})
        except NotFound:
            return []  # it still has the version from before this one
        except BookkeepingError:
            return [Problem(f"{name} doesn't answer.", shuts_out=True)]
        # A version from before this one says nothing about support.
        if ends_at := _time(said.get("support_until")):
            self._support_until[business.number] = ends_at
        else:
            self._support_until.pop(business.number, None)
        problems = []
        backed_up_at = _time(said["backed_up_at"])
        if backed_up_at is None or now - backed_up_at > OLDEST_BACKUP:
            problems.append(Problem(f"{name} has no backup of the last 2 days."))
        if any(now - _time(each["last_at"]) < ERRORS_COUNT_FOR for each in said["errors"]):
            problems.append(Problem(f"{name} had errors. `cardlot-desk health` shows them."))
        return problems

    def _of_certificate(self, now: datetime) -> list[Problem]:
        """Not every minute."""
        if self._certificate is None or time.monotonic() - self._certificate[0] > CERTIFICATE_EVERY_SECONDS:
            try:
                ends = self._certificate_ends(self._address)
                ending = ends is not None and ends - now < CERTIFICATE_LEFT
                found = [Problem("The web address's certificate ends soon, and Caddy didn't renew it.")]
                self._certificate = (time.monotonic(), found if ending else [])
            except (OSError, ValueError):  # ssl's own errors are OSErrors
                return [Problem("The web address's certificate can't be checked.")]
        return self._certificate[1]

    def _of_copy(self, now: datetime) -> list[Problem]:
        copy = read_state(self._offsite_dir)
        if copy == State():  # not switched on yet
            return []
        copied_at = _time(copy.copied_at or None)
        problems = []
        if copy.copy_problem or copied_at is None or now - copied_at > OLDEST_COPY:
            problems.append(Problem("The backups don't reach the other company. `cardlot-offsite status` says why."))
        if copy.test_problem:
            problems.append(Problem("A backup from the other company didn't come back whole in the monthly test."))
        return problems

    def keep_looking(self, stop: threading.Event) -> None:
        """Runs in its own thread until ``stop`` is set."""
        while not stop.is_set():
            try:
                self.look()
            except Exception:
                logger.exception("Looking whether everything works failed; trying again in a minute.")
            stop.wait(LOOK_EVERY_SECONDS)


def is_watcher(password: str, authorization: str) -> bool:
    return hmac.compare_digest(authorization.encode(), f"Bearer {password}".encode())


def certificate_ends_at(address: str) -> datetime | None:
    """Of the web server on this same machine, asked the way a browser does. None without HTTPS."""
    parts = urlsplit(address)
    if parts.scheme != "https" or parts.hostname is None:
        return None
    with (
        socket.create_connection(("127.0.0.1", HTTPS_PORT), timeout=10) as line,
        ssl.create_default_context().wrap_socket(line, server_hostname=parts.hostname) as safe,
    ):
        return datetime.fromtimestamp(ssl.cert_time_to_seconds(safe.getpeercert()["notAfter"]), UTC)


def in_words(businesses: Businesses, server: Server, versions: Versions) -> str:
    """For ``cardlot-desk health``: every business with what helps to keep it running, and nothing about its trade."""
    return "\n\n".join(_one_in_words(each, server, versions) for each in businesses.open_ones()) or "No businesses yet."


def _one_in_words(business: Business, server: Server, versions: Versions) -> str:
    lines = [f"{business.number}  {business.name}  (version {versions.of(business.number)[:8] or 'unknown'})"]
    try:
        said = server.ask(business.number, HOW_IT_GOES, {})
    except NotFound:
        return "\n".join([*lines, "   Its version can't say how it goes yet."])
    except BookkeepingError:
        return "\n".join([*lines, f"   Doesn't answer. `journalctl -u cardlot@{business.number} -n 50` says why."])
    lines += [
        f"   Last used:    {_day(said['last_used_at'])}",
        f"   Last backup:  {_day(said['backed_up_at'])}",
        f"   Broken:       {', '.join(said['broken_connections']) or 'nothing'}",
        f"   Set-up:       {_set_up(said['still_to_set_up'], business.made_at)}",
    ]
    if said.get("support_until"):
        lines.append(f"   Support:      may look until {_day(said['support_until'])}")
    for title, troubles in (("Errors", said["errors"]), ("Slow", said["slow"])):
        lines += [f"   {title}:" for _ in troubles[:1]]
        lines += [f"      {_trouble(each)}" for each in troubles]
    return "\n".join(lines)


def _set_up(still_to_do: list[str], made_at: str) -> str:
    return f"since {_day(made_at)}, still to do: {', '.join(still_to_do)}" if still_to_do else "finished"


def _trouble(said: dict[str, Any]) -> str:
    longest = f", at most {said['longest_seconds']} seconds" if said["longest_seconds"] else ""
    return f"{said['what']}: {said['times']} times{longest}, last {_day(said['last_at'])}"


def _day(text: str | None) -> str:
    at = _time(text)
    return f"{at:%Y-%m-%d %H:%M} UTC" if at else "never"


def _time(text: str | None) -> datetime | None:
    return datetime.fromisoformat(text).astimezone(UTC) if text else None
