"""What every service with a key typed on the Connections page (#440) has in common: where the key is, and taking it
away again. Each service adds how its key is checked and which client uses it."""

from __future__ import annotations

import logging
import threading

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import User
from ..own_keys import OwnKeys

logger = logging.getLogger(__name__)


class TypedKeys:
    """One per service and app. ``own_keys`` is None where CARDLOT has no place to keep a key: the practice copy, and
    most tests."""

    service: str  # its name in the file of own_keys.py and in the address
    name: str  # what people call it

    def __init__(self, own_keys: OwnKeys | None) -> None:
        self._own_keys = own_keys
        self._lock = threading.Lock()  # two people connecting at once would mix what each of them typed
        self._saved: dict[str, str] = {}

    def saved(self) -> dict[str, str]:
        return self._saved

    def takes_keys(self) -> bool:
        return self._own_keys is not None

    def disconnect(self, session: Session, user: User) -> None:
        own_keys = self._ready_to_save()
        with self._lock:
            own_keys.forget(self.service)
            self._use_saved()
            audit.log(session, user, "connection.disconnect", "connection", self.service, self.name)

    def _start(self) -> None:
        """The last step of ``__init__``. A problem with the file must not keep CARDLOT closed."""
        try:
            self._use_saved()
        except BookkeepingError:
            logger.exception("%s starts without the key typed on the Connections page.", self.name)

    def _ready_to_save(self) -> OwnKeys:
        if self._own_keys is None:
            raise BookkeepingError("This CARDLOT has no place to keep a key, so nothing was saved.")
        return self._own_keys

    def _use_saved(self) -> None:
        self._saved = self._own_keys.of(self.service) if self._own_keys else {}
        self._use(self._saved)

    def _use(self, saved: dict[str, str]) -> None:
        """From now on CARDLOT asks the service with these, or with the key from the computer's own settings."""
        raise NotImplementedError
