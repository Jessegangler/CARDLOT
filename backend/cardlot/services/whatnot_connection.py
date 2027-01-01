"""Connecting Whatnot on the Connections page (#440): one read-only key, tried at Whatnot before it is saved.

What a person enters wins over WHATNOT_API_TOKEN from the computer's own settings. That keeps working.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..marketing_sources import WhatnotClient
from ..models import User
from ..own_keys import OwnKeys
from .outside_analytics import OutsideAnalytics, Source
from .typed_keys import TypedKeys

KEY_START = "wn_pat_tk_"  # https://developers.whatnot.com/getting-started/authentication
KEY = re.compile(KEY_START + r"[A-Za-z0-9_.\-]+")


class WhatnotConnection(TypedKeys):
    service = "whatnot"
    name = "Whatnot"

    def __init__(
        self,
        own_keys: OwnKeys | None,
        analytics: OutsideAnalytics,
        from_settings: WhatnotClient | None,
        make_client: Callable[[str], WhatnotClient] = WhatnotClient,
    ) -> None:
        super().__init__(own_keys)
        self._analytics = analytics
        self._from_settings = from_settings
        self.make_client = make_client
        self._start()

    def is_from_settings(self) -> bool:
        return self._analytics.has_key(Source.WHATNOT) and not self.saved().get("key")

    def save_key(self, session: Session, user: User, typed: str) -> None:
        """Connected from here on, because Whatnot just answered. A key that fails leaves the working one."""
        own_keys = self._ready_to_save()
        key = _checked_key(typed)
        with self._lock:
            self.make_client(key).check_key()
            own_keys.save(self.service, key=key)
            self._use_saved()
            audit.log(session, user, "connection.connect", "connection", self.service, self.name)
        self._analytics.figures(session, Source.WHATNOT)

    def _use(self, saved: dict[str, str]) -> None:
        key = saved.get("key")
        self._analytics.use_whatnot(self.make_client(key) if key else self._from_settings)


def _checked_key(typed: str) -> str:
    key = typed.strip()
    if not key:
        raise BookkeepingError("Paste the key first.")
    if not key.startswith(KEY_START):
        raise BookkeepingError(
            f"This isn't the key. It begins with {KEY_START} and Whatnot shows it only once, right after you make it. "
            "Is that page closed? Open the key at Whatnot and press “Regenerate”."
        )
    if not KEY.fullmatch(key):
        raise BookkeepingError("There is more here than the key. Use the copy button beside the key on Whatnot's page.")
    return key
