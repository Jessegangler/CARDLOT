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


class SourceError(BookkeepingError):
    """YouTube or Whatnot refused a request or could not be reached."""


class YouTubeClient:
    def __init__(self, api_key: str, handle: str, api: str = YOUTUBE_API) -> None:
        """``handle`` is the channel's @name, with or without the @."""
        self._headers = {"X-Goog-Api-Key": api_key}
        self._handle = handle
        self._api = api

    def channel_statistics(self) -> dict[str, Any]:
        """``viewCount`` and ``subscriberCount`` as text, and ``hiddenSubscriberCount``."""
        query = urllib.parse.urlencode({"part": "statistics", "forHandle": self._handle})
        channels = _get_json("YouTube", f"{self._api}/channels?{query}", self._headers).get("items")
        if not channels:
            raise SourceError(f"YouTube has no channel called {self._handle}. Check YOUTUBE_CHANNEL.")
        return channels[0]["statistics"]


class WhatnotClient:
    def __init__(self, token: str, api: str = WHATNOT_API) -> None:
        self._headers = {"Authorization": f"Bearer {token}"}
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

    def _get(self, path: str) -> dict[str, Any]:
        time.sleep(WHATNOT_PAUSE_SECONDS)
        return _get_json("Whatnot", self._api + path, self._headers)


def _get_json(source: str, url: str, headers: dict[str, str]) -> dict[str, Any]:
    request = urllib.request.Request(url, headers={"Accept": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise SourceError(f"{source} refused: {_reason(error)}") from error
    except (OSError, ValueError) as error:
        raise SourceError(f"Could not reach {source}. Check the internet and try again.") from error


def _reason(error: urllib.error.HTTPError) -> str:
    """YouTube answers {error: {message}}; Whatnot answers {title, detail}."""
    try:
        body = json.load(error)
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return f"error {error.code}"
    google = body.get("error")
    message = google.get("message") if isinstance(google, dict) else body.get("detail") or body.get("title")
    return str(message or f"error {error.code}")
