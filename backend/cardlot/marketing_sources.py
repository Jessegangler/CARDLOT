"""Reads the channel figures from YouTube and the show figures from Whatnot. Nothing here can change either account.

https://developers.google.com/youtube/v3/docs/channels/list and https://developers.whatnot.com/api-reference
eBay's figures come through its own client (ebay.py), because they need the seller's sign-in.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator
from typing import Any

from .errors import BookkeepingError

YOUTUBE_API = "https://www.googleapis.com/youtube/v3"
WHATNOT_API = "https://api.whatnot.com/seller-api/rest/v2"
# A person is waiting for the page, so give up sooner than an import would.
REQUEST_TIMEOUT_SECONDS = 10
# Whatnot allows 10 requests a second.
WHATNOT_PAUSE_SECONDS = 0.1
WHATNOT_PAGE_SIZE = 50


HTTP_UNAUTHORIZED = 401
HTTP_FORBIDDEN = 403
HTTP_TOO_MANY_REQUESTS = 429
HTTP_SERVER_ERROR = 500
LIMIT_USED_UP = {"RATE_LIMIT_EXCEEDED", "quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded"}
# What to do for each of Google's own names for a problem (https://cloud.google.com/apis/design/errors, and the YouTube
# Data API's older names). Any other problem is shown in Google's words.
YOUTUBE_PROBLEMS: tuple[tuple[set[str], str], ...] = (
    (
        {"API_KEY_INVALID", "keyInvalid"},
        "Google doesn't know this YouTube key. Copy it again with the copy button on Google's page.",
    ),
    (
        {"SERVICE_DISABLED", "accessNotConfigured"},
        "“YouTube Data API v3” is still off in the key's Google project. Turn it on there. Just did that? Wait a few "
        "minutes, then try again.",
    ),
    (
        {"API_KEY_SERVICE_BLOCKED"},
        "This key isn't allowed to read YouTube. On Google's page, open the key, and under “API restrictions” tick "
        "“YouTube Data API v3”.",
    ),
    (
        {
            "API_KEY_HTTP_REFERRER_BLOCKED",
            "API_KEY_IP_ADDRESS_BLOCKED",
            "API_KEY_ANDROID_APP_BLOCKED",
            "API_KEY_IOS_APP_BLOCKED",
        },
        "This key only works from certain websites or apps. On Google's page, open the key, and set “Application "
        "restrictions” to “None”.",
    ),
    (
        {"CONSUMER_SUSPENDED"},
        "Google suspended the project that this YouTube key belongs to. Open the project on Google's page to see why.",
    ),
    (
        LIMIT_USED_UP,
        "YouTube's daily limit for this key is used up. The key is fine: try again tomorrow.",
    ),
)

# What to do when Whatnot refuses, by the HTTP status. Whatnot's own words come before it.
WHATNOT_PROBLEMS = {
    HTTP_UNAUTHORIZED: "The key is wrong, was deleted or has run out. Make a new one at Whatnot and paste it under "
    "Settings › Connections.",
    HTTP_FORBIDDEN: "The key needs the permissions “read:shows” and “read:reports”. Open it at Whatnot, press “Edit” "
    "and tick both.",
}


class SourceError(BookkeepingError):
    """YouTube or Whatnot refused a request or could not be reached. ``reasons`` are Google's names for why.
    ``passes_by_itself``: nobody has to do anything, such as when the service is down for a while. ``status`` is the
    HTTP status of a refusal."""

    def __init__(
        self, message: str, reasons: frozenset[str] = frozenset(), passes_by_itself: bool = False, status: int = 0
    ) -> None:
        super().__init__(message)
        self.status = status
        self.reasons = reasons
        self.passes_by_itself = passes_by_itself or bool(reasons & LIMIT_USED_UP)


class YouTubeClient:
    def __init__(self, api_key: str, handle: str, api: str = YOUTUBE_API) -> None:
        """``handle`` is the channel's @name, with or without the @."""
        self._api_key = api_key
        self._handle = handle
        self._api = api

    def for_channel(self, handle: str) -> YouTubeClient:
        """The same key, for another channel."""
        return YouTubeClient(self._api_key, handle, self._api)

    def channel_statistics(self) -> dict[str, Any]:
        """``viewCount`` and ``subscriberCount`` as text, and ``hiddenSubscriberCount``."""
        channels = self._get("channels", {"part": "statistics", "forHandle": self._handle}).get("items")
        if not channels:
            raise SourceError(
                f"YouTube has no channel called {self._handle}. Copy the @name from the channel's page: its title can "
                "be different."
            )
        return channels[0]["statistics"]

    def check_key(self) -> None:
        """Raises SourceError unless the key may read YouTube. Asks for the list of languages, the smallest answer."""
        self._get("i18nLanguages", {"part": "snippet"})

    def _get(self, what: str, query: dict[str, str]) -> dict[str, Any]:
        url = f"{self._api}/{what}?{urllib.parse.urlencode(query)}"
        try:
            return _get_json("YouTube", url, {"X-Goog-Api-Key": self._api_key}, self._api_key)
        except SourceError as error:
            for names, what_to_do in YOUTUBE_PROBLEMS:
                if error.reasons & names:
                    raise SourceError(what_to_do, error.reasons) from error
            raise


class WhatnotClient:
    def __init__(self, token: str, api: str = WHATNOT_API) -> None:
        self._token = token
        self._api = api

    def ended_shows(self) -> Iterator[dict[str, Any]]:
        """The seller's finished shows, latest first. A page is only asked for when the caller gets to it."""
        query = {"status": "ended", "limit": str(WHATNOT_PAGE_SIZE)}
        while True:
            page = self._get(f"/shows?{urllib.parse.urlencode(query)}")
            yield from page.get("data", [])
            if not page.get("next_cursor"):
                return
            query["cursor"] = page["next_cursor"]

    def show_analytics(self, show_id: str) -> dict[str, Any]:
        """The figures are null until Whatnot has worked them out, and stay null for private and rehearsal shows."""
        return self._get(f"/analytics/shows/{urllib.parse.quote(show_id, safe='')}")

    def check_key(self) -> None:
        """Raises SourceError unless the key may read shows and, once there is a finished show, its figures."""
        show = next(self.ended_shows(), None)
        if show is not None:
            self.show_analytics(show["id"])

    def _get(self, path: str) -> dict[str, Any]:
        time.sleep(WHATNOT_PAUSE_SECONDS)
        try:
            return _get_json("Whatnot", self._api + path, {"Authorization": f"Bearer {self._token}"}, self._token)
        except SourceError as error:
            if error.status not in WHATNOT_PROBLEMS:
                raise
            said = str(error).rstrip(".")
            raise SourceError(f"{said}. {WHATNOT_PROBLEMS[error.status]}", status=error.status) from error


def _get_json(source: str, url: str, headers: dict[str, str], key: str) -> dict[str, Any]:
    """``key`` is taken out of what the service says: some of Google's sentences name it, and an error is shown and
    saved in a notice."""
    request = urllib.request.Request(url, headers={"Accept": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if error.code >= HTTP_SERVER_ERROR:
            raise SourceError(
                f"{source} isn't answering right now (error {error.code}). Your key is fine. Try again in a few "
                "minutes.",
                passes_by_itself=True,
            ) from error
        message, reasons = _reason(error)
        if key:
            message = message.replace(key, "(your key)")
        too_many = error.code == HTTP_TOO_MANY_REQUESTS
        raise SourceError(f"{source} refused: {message}", reasons, too_many, error.code) from error
    except (OSError, ValueError) as error:
        raise SourceError(
            f"Could not reach {source}. Check the internet and try again.", passes_by_itself=True
        ) from error


def _reason(error: urllib.error.HTTPError) -> tuple[str, frozenset[str]]:
    """YouTube answers {error: {message, errors: [{reason}], details: [{reason}]}}; Whatnot answers {title, detail}."""
    try:
        body = json.load(error)
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return f"error {error.code}", frozenset()
    google = body.get("error")
    if isinstance(google, dict):
        each = [*google.get("errors", []), *google.get("details", [])]
        reasons = frozenset(str(row["reason"]) for row in each if isinstance(row, dict) and row.get("reason"))
        return str(google.get("message") or f"error {error.code}"), reasons
    return str(body.get("detail") or body.get("title") or f"error {error.code}"), frozenset()
