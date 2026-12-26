"""Opens and closes a business on the server: each is the system service ``cardlot@<number>`` (scripts/server/). Its
own requests to a business go over the same socket as the browsers', with a header that no browser can send."""

from __future__ import annotations

import subprocess
import time
from pathlib import Path

import httpx

from .businesses import Business, DeskProblem, Owner

SOCKETS = Path("/run/cardlot")
BUSINESS, THROW_AWAY = "cardlot@{}.service", "cardlot-throw-away@{}.service"
OPEN_WAIT_SECONDS = 60
ASK_SECONDS = 30
POLL_SECONDS = 0.25
# Only the front desk may send this: app.py takes it out of whatever comes from outside.
FROM_DESK = "x-cardlot-desk"
HEALTH = "/api/health"
FIRST_OWNER = "/front-desk/first-owner"


def socket_of(number: int) -> str:
    return str(SOCKETS / str(number) / "cardlot.sock")


class ThisServer:
    def open(self, number: int) -> None:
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

    def first_owner(self, number: int, business_name: str, owner: Owner) -> str:
        details = {
            "business_name": business_name,
            "username": owner.username,
            "display_name": owner.display_name,
        }
        try:
            answer = self._ask(number, "POST", FIRST_OWNER, details)
            said = answer.json()
        except (httpx.HTTPError, ValueError) as problem:
            raise DeskProblem(f"Business {number} didn't answer: {problem}") from problem
        if not answer.is_success:
            raise DeskProblem(str(said.get("detail")))
        return said["link"]

    def _ask(self, number: int, method: str, path: str, body: dict[str, str] | None = None) -> httpx.Response:
        with httpx.Client(transport=httpx.HTTPTransport(uds=socket_of(number)), timeout=ASK_SECONDS) as business:
            return business.request(method, f"http://cardlot{path}", json=body, headers={FROM_DESK: "yes"})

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
