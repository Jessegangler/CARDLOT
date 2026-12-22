"""The figures that live on eBay, Whatnot and YouTube, for Performance > Marketing.

They are asked for when the page opens and kept in memory for a short while. Nothing is saved in the database.
"""

from __future__ import annotations

import enum
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy.orm import Session

from ..ebay import NOT_APPROVED, SCOPE_ANALYTICS, EbayClient, EbayError
from ..errors import BookkeepingError
from ..marketing_sources import WhatnotClient, YouTubeClient
from . import ebay_account

KEEP_SECONDS = 15 * 60
EBAY_DAYS = 30
# The latest show can be a rehearsal or still being counted, so look a few shows back.
SHOWS_TO_TRY = 5

IMPRESSIONS = "TOTAL_IMPRESSION_TOTAL"  # the figure eBay's own Seller Hub shows
SEARCH_IMPRESSIONS = "LISTING_IMPRESSION_SEARCH_RESULTS_PAGE"
SEARCH_CLICKS = "LISTING_VIEWS_SOURCE_SEARCH_RESULTS_PAGE"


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
    ``show_date`` say which Whatnot show was counted."""

    state: State
    error: str = ""
    figures: dict[str, float | None] = field(default_factory=dict)
    show_title: str = ""
    show_date: str = ""


NOT_CONNECTED = SourceFigures(State.NOT_CONNECTED)


class OutsideAnalytics:
    """One per app. A figure that loaded is kept for KEEP_SECONDS; an error is not, so the next visit tries again."""

    def __init__(self, ebay: EbayClient | None, whatnot: WhatnotClient | None, youtube: YouTubeClient | None) -> None:
        self._ebay = ebay
        self._whatnot = whatnot
        self._youtube = youtube
        self._kept: dict[Source, tuple[float, SourceFigures]] = {}
        self._locks = {source: threading.Lock() for source in Source}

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
            try:
                loaded = loaders[source]()
            except BookkeepingError as error:
                return SourceFigures(State.ERROR, error=str(error))
            if loaded.state == State.READY:
                self._kept[source] = (time.monotonic() + KEEP_SECONDS, loaded)
            return loaded


def ebay_figures(session: Session, ebay: EbayClient | None) -> SourceFigures:
    """The last EBAY_DAYS days. eBay's pretend site counts as not connected: its figures are made up."""
    if ebay is None or ebay.environment != "production" or ebay_account.connection(session, ebay) is None:
        return NOT_CONNECTED
    try:
        token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_ANALYTICS,))
    except EbayError as error:
        if error.code == NOT_APPROVED:
            raise BookkeepingError(
                "eBay was connected before CARDLOT asked to see these figures. Connect eBay again in Sabo."
            ) from error
        raise
    today = date.today()
    metrics = (IMPRESSIONS, SEARCH_IMPRESSIONS, SEARCH_CLICKS)
    totals = ebay.traffic_totals(token, today - timedelta(days=EBAY_DAYS), today, metrics)
    searched = totals[SEARCH_IMPRESSIONS]
    # Worked out here: a daily rate cannot be added up, and eBay does not say if its own is a percent or a fraction.
    click_through = round(100 * totals[SEARCH_CLICKS] / searched, 2) if searched else None
    return SourceFigures(
        State.READY, figures={"impressions": totals[IMPRESSIONS], "click_through_percent": click_through}
    )


def whatnot_figures(whatnot: WhatnotClient | None) -> SourceFigures:
    """How many different people watched the latest show that Whatnot has counted."""
    if whatnot is None:
        return NOT_CONNECTED
    for show in whatnot.ended_shows(SHOWS_TO_TRY):
        viewers = whatnot.show_analytics(show["id"]).get("distinct_viewers_count")
        if viewers is not None:
            return SourceFigures(
                State.READY,
                figures={"viewers": viewers},
                show_title=show.get("title") or "",
                show_date=show.get("scheduled_start_at") or "",
            )
    return SourceFigures(State.READY, figures={"viewers": None})


def youtube_figures(youtube: YouTubeClient | None) -> SourceFigures:
    if youtube is None:
        return NOT_CONNECTED
    statistics = youtube.channel_statistics()
    hidden = statistics.get("hiddenSubscriberCount")
    subscribers = None if hidden else int(statistics["subscriberCount"])
    return SourceFigures(State.READY, figures={"views": int(statistics["viewCount"]), "subscribers": subscribers})
