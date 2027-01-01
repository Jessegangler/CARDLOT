"""Connecting YouTube on the Connections page (#440): the key, then the channel's name, each tried at YouTube at once.

What a person enters wins over YOUTUBE_API_KEY and YOUTUBE_CHANNEL from the computer's own settings. Those keep working.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..marketing_sources import YouTubeClient
from ..models import User
from ..own_keys import OwnKeys
from .outside_analytics import OutsideAnalytics, Source
from .typed_keys import TypedKeys

KEY_CHARACTERS = re.compile(r"[A-Za-z0-9_.\-]+")
CHANNEL_NAME = re.compile(r"@[^\s/?#&@]+")
CHANNEL_ID = re.compile(r"UC[A-Za-z0-9_\-]{22}")


class YouTubeConnection(TypedKeys):
    service = "youtube"
    name = "YouTube"

    def __init__(
        self,
        own_keys: OwnKeys | None,
        analytics: OutsideAnalytics,
        from_settings: YouTubeClient | None,
        shared: YouTubeClient | None = None,
        make_client: Callable[[str, str], YouTubeClient] = YouTubeClient,
    ) -> None:
        """``shared`` has CARDLOT's own key, on a server with several businesses: each only types its channel (#463)."""
        super().__init__(own_keys)
        self._shared = shared
        self._analytics = analytics
        self._from_settings = from_settings
        self.make_client = make_client
        self._start()

    def is_from_settings(self) -> bool:
        saved = self.saved()
        return self._from_settings is not None and not (saved.get("key") and saved.get("channel"))

    def needs_only_the_channel(self) -> bool:
        return self._shared is not None

    def save_key(self, session: Session, user: User, typed: str) -> None:
        """Saved only once YouTube takes it. Connected before? Then the same channel is read with the new key."""
        own_keys = self._ready_to_save()
        key = _checked_key(typed)
        with self._lock:
            self.make_client(key, "").check_key()
            own_keys.save(self.service, key=key)
            self._use_saved()
            audit.log(session, user, "connection.key", "connection", self.service, self.name)

    def save_channel(self, session: Session, user: User, typed: str) -> None:
        """Connected from here on, because YouTube just answered with the channel's figures."""
        own_keys = self._ready_to_save()
        channel = _checked_channel(typed)
        with self._lock:
            client = self._client_for(self.saved().get("key"), channel)
            if client is None:
                raise BookkeepingError("The YouTube key isn't saved yet. Go one step back and paste it first.")
            client.channel_statistics()
            own_keys.save(self.service, channel=channel)
            self._use_saved()
            audit.log(session, user, "connection.connect", "connection", self.service, f"YouTube, {channel}")
        self._analytics.figures(session, Source.YOUTUBE)

    def _use(self, saved: dict[str, str]) -> None:
        channel = saved.get("channel")
        client = self._client_for(saved.get("key"), channel) if channel else None
        self._analytics.use_youtube(client or self._from_settings)

    def _client_for(self, key: str | None, channel: str) -> YouTubeClient | None:
        if key:
            return self.make_client(key, channel)
        return self._shared.for_channel(channel) if self._shared else None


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
