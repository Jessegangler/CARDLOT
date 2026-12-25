"""Connecting YouTube on the Connections page (#440): the key, then the channel's name, each tried at YouTube at once.

What a person enters wins over YOUTUBE_API_KEY and YOUTUBE_CHANNEL from the computer's own settings. Those keep working.
"""

from __future__ import annotations

import logging
import re
import threading
from collections.abc import Callable

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..marketing_sources import YouTubeClient
from ..models import User
from ..own_keys import OwnKeys
from .outside_analytics import OutsideAnalytics, Source

SERVICE = "youtube"
logger = logging.getLogger(__name__)
KEY_CHARACTERS = re.compile(r"[A-Za-z0-9_.\-]+")
CHANNEL_NAME = re.compile(r"@[^\s/?#&@]+")
CHANNEL_ID = re.compile(r"UC[A-Za-z0-9_\-]{22}")


class YouTubeConnection:
    """One per app. ``own_keys`` is None where CARDLOT has no place to keep a key: the practice copy, and most
    tests."""

    def __init__(
        self,
        own_keys: OwnKeys | None,
        analytics: OutsideAnalytics,
        from_settings: YouTubeClient | None,
        make_client: Callable[[str, str], YouTubeClient] = YouTubeClient,
    ) -> None:
        self._own_keys = own_keys
        self._analytics = analytics
        self._from_settings = from_settings
        self._lock = threading.Lock()  # two people connecting at once would mix one's key with the other's channel
        self.make_client = make_client
        self._saved: dict[str, str] = {}
        try:
            self._use_saved()
        except BookkeepingError:  # a problem with the file must not keep CARDLOT closed
            logger.exception("YouTube starts without the key typed on the Connections page.")

    def saved(self) -> dict[str, str]:
        return self._saved

    def is_from_settings(self) -> bool:
        saved = self.saved()
        return self._from_settings is not None and not (saved.get("key") and saved.get("channel"))

    def save_key(self, session: Session, user: User, typed: str) -> None:
        """Saved only once YouTube takes it. Connected before? Then the same channel is read with the new key."""
        own_keys = self._ready_to_save()
        key = _checked_key(typed)
        with self._lock:
            self.make_client(key, "").check_key()
            own_keys.save(SERVICE, key=key)
            self._use_saved()
            audit.log(session, user, "connection.key", "connection", SERVICE, "YouTube")

    def save_channel(self, session: Session, user: User, typed: str) -> None:
        """Connected from here on, because YouTube just answered with the channel's figures."""
        own_keys = self._ready_to_save()
        channel = _checked_channel(typed)
        with self._lock:
            key = self.saved().get("key")
            if not key:
                raise BookkeepingError("The YouTube key isn't saved yet. Go one step back and paste it first.")
            self.make_client(key, channel).channel_statistics()
            own_keys.save(SERVICE, channel=channel)
            self._use_saved()
            audit.log(session, user, "connection.connect", "connection", SERVICE, f"YouTube, {channel}")
        self._analytics.figures(session, Source.YOUTUBE)

    def disconnect(self, session: Session, user: User) -> None:
        own_keys = self._ready_to_save()
        with self._lock:
            own_keys.forget(SERVICE)
            self._use_saved()
            audit.log(session, user, "connection.disconnect", "connection", SERVICE, "YouTube")

    def _ready_to_save(self) -> OwnKeys:
        if self._own_keys is None:
            raise BookkeepingError("This CARDLOT has no place to keep a key, so nothing was saved.")
        return self._own_keys

    def _use_saved(self) -> None:
        self._saved = self._own_keys.of(SERVICE) if self._own_keys else {}
        key, channel = self._saved.get("key"), self._saved.get("channel")
        client = self.make_client(key, channel) if key and channel else self._from_settings
        self._analytics.use_youtube(client)


def _checked_key(typed: str) -> str:
    key = typed.strip()
    if not key:
        raise BookkeepingError("Paste the key first.")
    if key.startswith("@") or "youtube.com" in key:
        raise BookkeepingError("This looks like the channel's name. That comes in the next step. Paste the key here.")
    if key.endswith(".apps.googleusercontent.com") or key.startswith("GOCSPX-"):
        raise BookkeepingError(
            "This belongs to an “OAuth client”, which is something else. On Google's page, choose “Create "
            "credentials”, then “API key”, and copy what it shows."
        )
    if not KEY_CHARACTERS.fullmatch(key):
        raise BookkeepingError("There is more here than the key. Use the copy button beside the key on Google's page.")
    return key


def _checked_channel(typed: str) -> str:
    """The @name, also out of a whole address such as https://www.youtube.com/@example/videos."""
    text = typed.strip()
    if not text:
        raise BookkeepingError("Enter the channel's name first.")
    if "youtube.com" in text:
        found = CHANNEL_NAME.search(text)
        if found is None:
            raise BookkeepingError(
                "This address doesn't have the channel's @name in it. Enter the part that begins with @."
            )
        return found.group()
    if CHANNEL_ID.fullmatch(text):
        raise BookkeepingError("This is the channel's number. Enter its name, the part that begins with @.")
    channel = text if text.startswith("@") else f"@{text}"
    if not CHANNEL_NAME.fullmatch(channel):
        raise BookkeepingError(
            "This looks like the channel's title. Enter its @name, which has no spaces, such as @ExampleCardShop."
        )
    return channel
