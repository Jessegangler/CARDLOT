"""The figures that live on eBay, Whatnot and YouTube, for Performance > Marketing and the home page.

They are asked for when the page opens and kept in memory for a short while. Nothing is saved in the database.
"""

from __future__ import annotations

import enum
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..ebay import MOST_LISTINGS_PER_REPORT, NOT_APPROVED, SCOPE_ANALYTICS, EbayClient, EbayError
from ..errors import BookkeepingError
from ..marketing_sources import SourceError, WhatnotClient, YouTubeClient
from ..models import Card, CardStatus
from . import business, ebay_account

KEEP_SECONDS = 15 * 60
ERROR_KEEP_SECONDS = 5 * 60
# eBay allows 100 traffic-report calls a day and each look makes 3 (#275): its figures are kept 6 hours, at most 12
# calls a day, and a failed look an hour, so an error can't make a page that's left open ask over and over.
EBAY_KEEP_SECONDS = 6 * 60 * 60
EBAY_ERROR_KEEP_SECONDS = 60 * 60
# Views per listing come from the same report, one call for 200 listings (#395): while eBay answers, at most 12 more
# calls a day.
MOST_VIEW_REPORTS = 3
RECENT_DAYS = 90
EBAY_DAYS = 30
# The latest show can be a rehearsal or still being counted, so look a few shows back.
SHOWS_TO_TRY = 5

IMPRESSIONS = "TOTAL_IMPRESSION_TOTAL"  # the figure eBay's own Seller Hub shows


class Source(enum.StrEnum):
    EBAY = "ebay"
    WHATNOT = "whatnot"
    YOUTUBE = "youtube"


class State(enum.StrEnum):
    NOT_CONNECTED = "not_connected"
    READY = "ready"
    ERROR = "error"


@dataclass(frozen=True)
class SourceFigures:
    """``figures`` maps a name to its number, or to None when the service does not give it. ``show_title`` and
    ``show_date`` say which Whatnot show was counted. ``passes_by_itself``: an error that nobody has to fix."""

    state: State
    error: str = ""
    figures: dict[str, float | None] = field(default_factory=dict)
    show_title: str = ""
    show_date: str = ""
    read_at: str = ""  # when the figures were read from the service, so the page can say it
    passes_by_itself: bool = False


NOT_CONNECTED = SourceFigures(State.NOT_CONNECTED)


@dataclass(frozen=True)
class ListingViews:
    """How often each listing was looked at from ``since`` to ``until``, by eBay's item number. ``left_out``: listings
    that were not asked about, because there are more than MOST_VIEW_REPORTS reports hold."""

    state: State
    error: str = ""
    views: dict[str, int] = field(default_factory=dict)
    since: str = ""
    until: str = ""
    left_out: int = 0


NO_VIEWS = ListingViews(State.NOT_CONNECTED)


class OutsideAnalytics:
    """One per app. Figures that loaded are kept for KEEP_SECONDS (eBay's for EBAY_KEEP_SECONDS), and a failed answer
    for a shorter while, so an open page never asks over and over."""

    def __init__(self, ebay: EbayClient | None, whatnot: WhatnotClient | None, youtube: YouTubeClient | None) -> None:
        self._ebay = ebay
        self._whatnot = whatnot
        self._youtube = youtube
        self._kept: dict[Source, tuple[float, SourceFigures]] = {}
        self._locks = {source: threading.Lock() for source in Source}
        self._kept_views: tuple[float, ListingViews] | None = None
        self._views_lock = threading.Lock()

    def use_youtube(self, youtube: YouTubeClient | None) -> None:
        """From now on, without a restart (#440). What the one before it answered is forgotten."""
        with self._locks[Source.YOUTUBE]:
            self._youtube = youtube
            self._kept.pop(Source.YOUTUBE, None)

    def use_whatnot(self, whatnot: WhatnotClient | None) -> None:
        """The same for Whatnot."""
        with self._locks[Source.WHATNOT]:
            self._whatnot = whatnot
            self._kept.pop(Source.WHATNOT, None)

    def use_ebay(self, ebay: EbayClient | None) -> None:
        """The same for eBay."""
        with self._locks[Source.EBAY], self._views_lock:
            self._ebay = ebay
            self.forget_ebay()

    def forget_ebay(self) -> None:
        """Another sign-in, or none: the figures are about the account from before."""
        self._kept.pop(Source.EBAY, None)
        self._kept_views = None

    def has_key(self, source: Source) -> bool:
        return {Source.EBAY: self._ebay, Source.WHATNOT: self._whatnot, Source.YOUTUBE: self._youtube}[
            source
        ] is not None

    def last_look(self, source: Source) -> SourceFigures | None:
        """What it answered last, however long ago. Asks for nothing."""
        kept = self._kept.get(source)
        return kept[1] if kept else None

    def forget_failure(self, source: Source) -> None:
        """Before a person's own "Try again", so it really asks again. Not for eBay, which counts every call."""
        with self._locks[source]:
            last = self.last_look(source)
            if last is not None and last.state == State.ERROR:
                del self._kept[source]

    def figures(self, session: Session, source: Source) -> SourceFigures:
        loaders: dict[Source, Callable[[], SourceFigures]] = {
            Source.EBAY: lambda: ebay_figures(session, self._ebay),
            Source.WHATNOT: lambda: whatnot_figures(self._whatnot),
            Source.YOUTUBE: lambda: youtube_figures(self._youtube),
        }
        with self._locks[source]:
            expires_at, kept = self._kept.get(source, (0.0, NOT_CONNECTED))
            if time.monotonic() < expires_at:
                return kept
            is_ebay = source == Source.EBAY
            try:
                loaded = loaders[source]()
            except BookkeepingError as error:
                passes = isinstance(error, SourceError) and error.passes_by_itself
                failed = SourceFigures(State.ERROR, error=str(error), read_at=_now(), passes_by_itself=passes)
                keep = EBAY_ERROR_KEEP_SECONDS if is_ebay else ERROR_KEEP_SECONDS
                self._kept[source] = (time.monotonic() + keep, failed)
                return failed
            if loaded.state == State.READY:
                loaded = replace(loaded, read_at=_now())
                self._kept[source] = (time.monotonic() + (EBAY_KEEP_SECONDS if is_ebay else KEEP_SECONDS), loaded)
            return loaded

    def listing_views(self, session: Session) -> ListingViews:
        """Asked for when a person opens the list, and kept as long as eBay's other figures."""
        with self._views_lock:
            if self._kept_views and time.monotonic() < self._kept_views[0]:
                return self._kept_views[1]
            keep = EBAY_KEEP_SECONDS
            try:
                loaded = ebay_listing_views(session, self._ebay)
            except BookkeepingError as error:
                loaded, keep = ListingViews(State.ERROR, error=str(error)), EBAY_ERROR_KEEP_SECONDS
            if loaded.state != State.NOT_CONNECTED:
                self._kept_views = (time.monotonic() + keep, loaded)
            return loaded


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _ebay_token(session: Session, ebay: EbayClient | None) -> str | None:
    """None when eBay isn't connected. Its pretend site counts as not connected: its figures are made up."""
    if ebay is None or ebay.environment != "production" or ebay_account.connection(session, ebay) is None:
        return None
    try:
        return ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_ANALYTICS,))
    except EbayError as error:
        if error.code == NOT_APPROVED:
            raise BookkeepingError(
                "eBay was connected before CARDLOT asked to see these figures. Connect eBay again in Sabo."
            ) from error
        raise


def ebay_listing_views(session: Session, ebay: EbayClient | None) -> ListingViews:
    """For the cards listed now, the newest first, over the last EBAY_DAYS days up to yesterday."""
    token = _ebay_token(session, ebay)
    if ebay is None or token is None:
        return NO_VIEWS
    listed = (
        select(Card.ebay_item_id)
        .where(Card.status == CardStatus.LISTED, Card.ebay_item_id != "")
        .group_by(Card.ebay_item_id)
        .order_by(func.max(Card.listed_date).desc(), Card.ebay_item_id)
    )
    item_ids = list(session.scalars(listed))
    until = business.today(session) - timedelta(days=1)
    since = until - timedelta(days=EBAY_DAYS - 1)
    views: dict[str, int] = {}
    asked = item_ids[: MOST_VIEW_REPORTS * MOST_LISTINGS_PER_REPORT]
    for start in range(0, len(asked), MOST_LISTINGS_PER_REPORT):
        views |= ebay.listing_views(token, asked[start : start + MOST_LISTINGS_PER_REPORT], since, until)
    return ListingViews(
        State.READY,
        views=views,
        since=since.isoformat(),
        until=until.isoformat(),
        left_out=len(item_ids) - len(asked),
    )


def ebay_figures(session: Session, ebay: EbayClient | None) -> SourceFigures:
    """``impressions`` are for the last EBAY_DAYS days, ``impressions_before`` for as many days before that, and
    ``impressions_90_days`` for RECENT_DAYS.
    No click-through: it would be a figure we work out about how sellers do on eBay, which eBay's agreement wants
    written permission for (#275). The question is in the request to eBay; put it back if eBay says yes."""
    token = _ebay_token(session, ebay)
    if ebay is None or token is None:
        return NOT_CONNECTED

    def totals_until(end: date) -> dict[str, int]:
        metrics = (IMPRESSIONS,)
        return ebay.traffic_totals(token, end - timedelta(days=EBAY_DAYS - 1), end, metrics)

    # Up to yesterday, because today is not over: counting it would make the newest days look worse.
    yesterday = business.today(session) - timedelta(days=1)
    periods = [totals_until(yesterday - timedelta(days=back)) for back in range(0, RECENT_DAYS, EBAY_DAYS)]
    newest, before = periods[0], periods[1]
    return SourceFigures(
        State.READY,
        figures={
            "impressions": newest[IMPRESSIONS],
            "impressions_before": before[IMPRESSIONS],
            "impressions_90_days": sum(period[IMPRESSIONS] for period in periods),
        },
    )


def whatnot_figures(whatnot: WhatnotClient | None) -> SourceFigures:
    """``viewers`` is how many different people watched the latest show that Whatnot has counted. The impressions are
    that show's, the one's before it, and of every show in the last RECENT_DAYS days together."""
    if whatnot is None:
        return NOT_CONNECTED
    since = datetime.now(UTC) - timedelta(days=RECENT_DAYS)
    counted: list[tuple[dict[str, Any], dict[str, Any]]] = []
    recent_impressions = 0
    for tried, show in enumerate(whatnot.ended_shows()):
        is_recent = _started_after(show, since)
        if not is_recent and (counted or tried >= SHOWS_TO_TRY):
            break
        analytics = whatnot.show_analytics(show["id"])
        if analytics.get("distinct_viewers_count") is None:
            continue
        counted.append((show, analytics))
        if is_recent:
            recent_impressions += analytics.get("show_impression_count") or 0
    if not counted:
        return SourceFigures(State.READY, figures={"viewers": None})
    show, analytics = counted[0]
    return SourceFigures(
        State.READY,
        figures={
            "viewers": analytics["distinct_viewers_count"],
            "impressions_last_show": analytics.get("show_impression_count"),
            "impressions_show_before": counted[1][1].get("show_impression_count") if len(counted) > 1 else None,
            "impressions_90_days": recent_impressions,
        },
        show_title=show.get("title") or "",
        show_date=show.get("scheduled_start_at") or "",
    )


def _started_after(show: dict[str, Any], moment: datetime) -> bool:
    """A show without a start time counts as old: Whatnot lists those last."""
    start = show.get("scheduled_start_at")
    return bool(start) and datetime.fromisoformat(start) > moment


def youtube_figures(youtube: YouTubeClient | None) -> SourceFigures:
    if youtube is None:
        return NOT_CONNECTED
    statistics = youtube.channel_statistics()
    hidden = statistics.get("hiddenSubscriberCount")
    subscribers = None if hidden else int(statistics["subscriberCount"])
    return SourceFigures(State.READY, figures={"views": int(statistics["viewCount"]), "subscribers": subscribers})
