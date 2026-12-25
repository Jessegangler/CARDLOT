"""Staying within eBay's call limits (#275), so the account is never cut off. eBay's rules:
https://developer.ebay.com/develop/get-started/api-call-limits

Each eBay API has a daily limit. CARDLOT counts its own calls per API per day and stops well short of it: figures and
searches stop first (at FIGURES_SHARE of the limit); ending listings and checking orders (#231) keep going longer
(IMPORTANT_SHARE). When eBay answers "too many requests" (429), that API gets no call at all until the time eBay
gives, or for an hour if it gives none, and the screen says when it will try again. Nothing here ever retries.

eBay goes on counting while CARDLOT is closed, so the day's calls and the waits are kept in a small file (#584). It is
not in the database: a restore would bring back an older count, and a call is often made while a change is being saved,
when nothing else can be written there.
"""

from __future__ import annotations

import json
import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from . import us_time
from .whole_files import write_whole

# eBay's day starts at midnight in California; times are shown on the business's own clock (#428).
FIGURES_SHARE = 0.75
IMPORTANT_SHARE = 0.9
WAIT_WITHOUT_A_TIME = timedelta(hours=1)
SLOW_DOWN = "SLOW_DOWN"
# eBay's GraphQL calls all go to /graphql, but each kind has a limit of its own, so this one is counted by its name.
LISTING_SEARCH = "/graphql/sellerListingSearch"
CALLS_FILE = "ebay-calls.json"

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Limit:
    """``prefix`` is the start of the API's path. ``important``: ending listings and orders, which keep going when
    figures and searches have stopped for the day."""

    prefix: str
    name: str
    per_day: int
    important: bool = False


# The first prefix that matches counts. eBay's defaults, from the page above; the traffic report's 100 is what Jesse's
# check found for getTrafficReport. Fulfillment isn't on that page: look it up in the developer account before #231.
LIMITS = (
    Limit("/sell/analytics/v1/traffic_report", "eBay's traffic report", 100),
    Limit("/buy/browse", "eBay's search", 5_000),
    Limit("/buy/marketplace_insights", "eBay's sold search", 5_000),
    Limit("/sell/inventory", "eBay listings", 2_000_000, important=True),
    Limit("/sell/fulfillment", "eBay orders", 100_000, important=True),
    Limit("/commerce/media", "eBay photos", 200_000, important=True),
    Limit("/sell/account", "eBay account settings", 5_000, important=True),
    Limit("/sell/finances", "eBay payouts", 5_000, important=True),  # not on that page either: kept low
    # Before "/graphql". Its 5,000 is from https://developer.ebay.com/develop/api/sell/api_call_limits (#474).
    Limit(LISTING_SEARCH, "the list of your eBay listings", 5_000),
    Limit("/graphql", "eBay cancellations", 300, important=True),  # only createOrderCancellation goes there (#231)
    Limit("/commerce/taxonomy", "eBay categories", 5_000),
    # Not on that page: kept low. One call per sign-in, and a few an hour (#462).
    Limit("/commerce/identity", "eBay account names", 5_000, important=True),
    Limit("/commerce/notification", "eBay's keys for its notices", 5_000, important=True),
)


def limit_for(path: str) -> Limit | None:
    return next((limit for limit in LIMITS if path.startswith(limit.prefix)), None)


class CallLimits:
    """One per app. ``now`` gives the time, so tests can move it. ``shown_zone`` gives the clock the screen's times
    are on, as ``us_time`` takes it; the app points it at the business's time zone."""

    def __init__(self, now: Callable[[], datetime] | None = None) -> None:
        self._now = now or (lambda: datetime.now(UTC))
        self.shown_zone: Callable[[], int] = lambda: us_time.EASTERN
        self._lock = threading.Lock()
        self._day = ""
        self._counts: dict[str, int] = {}
        self._waiting_until: dict[str, datetime] = {}
        self._file: Path | None = None

    def keep_in(self, data_dir: Path) -> None:
        """Go on where the count was before CARDLOT was closed, and save every call from now on."""
        with self._lock:
            self._file = data_dir / CALLS_FILE
            try:
                saved = json.loads(self._file.read_text(encoding="utf-8"))
                day, counts = str(saved["day"]), {prefix: int(count) for prefix, count in saved["counts"].items()}
                waits = {prefix: datetime.fromisoformat(until) for prefix, until in saved["waiting_until"].items()}
            except FileNotFoundError:
                return
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                logger.exception("Today's eBay calls could not be read from %s. Counting from zero.", self._file)
                return
            self._day, self._counts, self._waiting_until = day, counts, waits

    def _save(self) -> None:
        """A full disk must not stop an eBay listing from being ended: the count then goes on in memory."""
        if self._file is None:
            return
        waits = {prefix: until.isoformat() for prefix, until in self._waiting_until.items()}
        try:
            write_whole(
                self._file, json.dumps({"day": self._day, "counts": self._counts, "waiting_until": waits}, indent=2)
            )
        except OSError:
            logger.exception("Today's eBay calls could not be saved in %s.", self._file)

    def _today(self) -> str:
        day = us_time.local(us_time.PACIFIC, self._now()).date().isoformat()
        if day != self._day:
            self._day, self._counts = day, {}
        return day

    def before_call(self, path: str) -> str | None:
        """Says why this call can't go now, or counts it and gives None."""
        limit = limit_for(path)
        if limit is None:
            return None
        until = self._waiting_until.get(limit.prefix)
        if until and self._now() < until:
            return self._slow_down_words(until)
        with self._lock:
            self._today()
            share = IMPORTANT_SHARE if limit.important else FIGURES_SHARE
            used = self._counts.get(limit.prefix, 0)
            if used >= int(limit.per_day * share):
                return f"CARDLOT has used today's share of {limit.name}. It tries again after midnight, eBay's time."
            self._counts[limit.prefix] = used + 1
            self._save()  # before the call goes out, so a crash can't lose it
            return None

    def slow_down(self, path: str, retry_after: str | None) -> str:
        """eBay answered 429: no call to that API until it says, or for an hour."""
        limit = limit_for(path)
        wait = WAIT_WITHOUT_A_TIME
        if retry_after and retry_after.strip().isdigit():
            wait = timedelta(seconds=max(1, int(retry_after.strip())))
        until = self._now() + wait
        if limit is not None:
            with self._lock:
                self._waiting_until[limit.prefix] = until
                self._save()
        return self._slow_down_words(until)

    def _slow_down_words(self, until: datetime) -> str:
        at = us_time.local(self.shown_zone(), until).strftime("%I:%M %p").lstrip("0")
        return f"eBay asked us to slow down. Trying again at {at}."

    def used_today(self, prefix: str) -> int:
        with self._lock:
            self._today()
            return self._counts.get(prefix, 0)
