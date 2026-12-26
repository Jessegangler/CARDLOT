"""Opens and closes a business on the server: each is the system service ``cardlot@<number>`` (scripts/server/). Its
own requests to a business go over the same socket as the browsers', with a header that no browser can send."""

from __future__ import annotations

import subprocess
import time
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import httpx

from ..errors import BookkeepingError, NotFound
from .businesses import Business, DeskProblem
from .headers import FROM_DESK, YES
from .versions import Versions

SOCKETS = Path("/run/cardlot")
BUSINESS, THROW_AWAY = "cardlot@{}.service", "cardlot-throw-away@{}.service"
OPEN_WAIT_SECONDS = 60
ASK_SECONDS = 30
POLL_SECONDS = 0.25
HEALTH = "/api/health"
DOOR = "/front-desk/"  # routes/front_desk.py


def socket_of(number: int) -> str:
    return str(SOCKETS / str(number) / "cardlot.sock")


class ThisServer:
    def open(self, number: int) -> None:
        if Versions().is_kept_closed(number):  # the service wouldn't start, and the others would wait for it
            raise DeskProblem(
                f"Business {number} waits for its books: `cardlot-update --go-back {number}`, or on a new server "
                "`cardlot-offsite bring-back`."
            )
        self._systemctl("start", BUSINESS.format(number))
        deadline = time.monotonic() + OPEN_WAIT_SECONDS
        while not self.answers(number):
            if time.monotonic() > deadline:
                raise DeskProblem(f"Business {number} doesn't open. `journalctl -u cardlot@{number} -n 50` says why.")
            time.sleep(POLL_SECONDS)

    def close(self, number: int) -> None:
        self._systemctl("stop", BUSINESS.format(number))

    def throw_away(self, number: int) -> None:
        self._systemctl("start", THROW_AWAY.format(number))  # done once this answers

    def answers(self, number: int) -> bool:
        try:
            return self._ask(number, "GET", HEALTH).status_code == httpx.codes.OK
        except httpx.HTTPError:
            return False

    def ask(self, number: int, what: str, details: Mapping[str, Any]) -> dict:
        try:
            answer = self._ask(number, "POST", DOOR + what, details)
            said = answer.json()
        except (httpx.HTTPError, ValueError) as problem:
            raise DeskProblem("This business doesn't answer now. Try again in a moment.") from problem
        if answer.is_success:
            return said
        # The business's own words, which are for the person.
        raise (NotFound if answer.status_code == httpx.codes.NOT_FOUND else BookkeepingError)(str(said.get("detail")))

    def _ask(self, number: int, method: str, path: str, body: Mapping[str, Any] | None = None) -> httpx.Response:
        with httpx.Client(transport=httpx.HTTPTransport(uds=socket_of(number)), timeout=ASK_SECONDS) as business:
            return business.request(method, f"http://cardlot{path}", json=body, headers={FROM_DESK: YES})

    def _systemctl(self, what: str, service: str) -> None:
        command = ["systemctl", "--no-ask-password", what, service]
        done = subprocess.run(command, capture_output=True, text=True)
        if done.returncode != 0:
            raise DeskProblem(done.stderr.strip() or f"`{' '.join(command)}` failed.")


def open_all(server: ThisServer, businesses: list[Business]) -> list[str]:
    """One after the other, so they don't all want the processor at once. Answers the problems: one business that
    doesn't open must not keep the others closed."""
    problems = []
    for business in businesses:
        try:
            server.open(business.number)
        except DeskProblem as problem:
            problems.append(str(problem))
    return problems
