"""eBay's rules that count for all businesses on a server together (#444), because they share CARDLOT's eBay keys.

* The daily limits on calls. Every minute each business says what it used and hears what the others leave (the sums are
  in ebay_limits.py). A business learns nothing else about the others.
* The notices about closed eBay accounts. The receiver keeps each one until it is told to delete it, so it goes there
  only after every business looked at it. Whose account it is, each business finds out for itself.
* Cutting a business off from eBay, when it breaks eBay's rules and so puts everyone's connection at risk.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import asdict
from datetime import datetime
from typing import Any

from ..ebay_limits import taken_by
from ..ebay_notices import Notice, NoticeReceiver
from ..errors import BookkeepingError
from .businesses import Business, Businesses, Server

SHARE_EVERY_SECONDS = 60
NOTICES_EVERY_ROUNDS = 60  # once an hour

logger = logging.getLogger("uvicorn.error")


class EbayForAll:
    def __init__(self, businesses: Businesses, server: Server, receiver: NoticeReceiver | None) -> None:
        self._businesses, self._server, self._receiver = businesses, server, receiver
        self._said: dict[int, dict[str, Any]] = {}  # what each business said last

    def share_calls(self) -> None:
        open_ones, off = self._businesses.open_ones(), self._businesses.without_ebay()
        for business in open_ones:
            others = [self._said.get(other.number, {}) for other in open_ones if other != business]
            # One that didn't answer since midnight, eBay's time, still counts yesterday's calls.
            day = max((each.get("day", "") for each in others), default="")
            used = [each.get("used", {}) if each.get("day") == day else {} for each in others]
            said = self._ask(
                business,
                "ebay-calls",
                {
                    "businesses": len(open_ones),
                    "day": day,
                    "taken": taken_by(used, len(open_ones)),
                    "waiting_until": _longest_waits(others),
                    "switched_off": business.number in off,
                },
            )
            if said is not None:
                self._said[business.number] = said

    def hand_over_notices(self) -> None:
        if self._receiver is None:
            return
        after, page = 0, None
        while page is None or page:
            try:
                page = self._receiver.waiting(after)
            except BookkeepingError as problem:
                self._show_everyone([], str(problem))  # their bell rings when this lasts (services/ebay_health.py)
                return
            if page or not after:
                done = self._show_everyone(page)
                if done:
                    self._receiver.picked_up(done)
            after = page[-1].id if page else after

    def _show_everyone(self, page: list[Notice], problem: str = "") -> list[int]:
        """The ones that every business is done with. One business that is closed keeps them all: nothing is lost."""
        open_ones = self._businesses.open_ones()
        done = {notice.id for notice in page} if open_ones else set()
        for business in open_ones:
            handed = {"notices": [asdict(notice) for notice in page], "problem": problem}
            said = self._ask(business, "ebay-notices", handed)
            done &= set(said["done"]) if said is not None else set()
        return sorted(done)

    def _ask(self, business: Business, what: str, details: dict[str, Any]) -> dict[str, Any] | None:
        try:
            return self._server.ask(business.number, what, details)
        except BookkeepingError as problem:
            logger.warning("Business %s didn't hear about eBay (%s): %s", business.number, what, problem)
            return None

    def keep_going(self, stop: threading.Event) -> None:
        """Runs in its own thread until ``stop`` is set. One failed round must not end it."""
        rounds = 0
        while not stop.is_set():
            try:
                self.share_calls()
                if rounds % NOTICES_EVERY_ROUNDS == 0:
                    self.hand_over_notices()
            except Exception:
                logger.exception("Sharing eBay between the businesses failed; trying again in a minute.")
            rounds += 1
            stop.wait(SHARE_EVERY_SECONDS)


def switch_ebay(businesses: Businesses, server: Server, number: int, off: bool) -> str:
    """Saved at the desk first, so it also counts when the business doesn't answer now."""
    if number not in {business.number for business in businesses.open_ones()}:
        raise BookkeepingError(f"There is no business {number}.")
    businesses.switch_ebay(number, off)
    now = f"eBay is {'off' if off else 'on'} for business {number}."
    try:
        server.ask(number, "ebay-switch", {"off": off})
    except BookkeepingError:
        return f"{now} It doesn't answer now, and hears it within a minute after it opens."
    return now


def _longest_waits(said: list[dict[str, Any]]) -> dict[str, str]:
    waits: dict[str, str] = {}
    for prefix, until in ((prefix, until) for each in said for prefix, until in each.get("waiting_until", {}).items()):
        if prefix not in waits or datetime.fromisoformat(until) > datetime.fromisoformat(waits[prefix]):
            waits[prefix] = until
    return waits
