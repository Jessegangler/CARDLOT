"""How each person set up a screen: the inventory database's filters and columns (#218, #221).

The screen decides what it saves and checks what it reads back, so a new column needs no change here. These are
personal choices, not business data, so they are not in the audit log.
"""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import User, ViewSettings

VIEWS = frozenset({"inventory", "connections"})
MAX_SETTINGS_LENGTH = 20_000


def load(session: Session, user: User, view: str) -> dict:
    _check_view(view)
    row = session.get(ViewSettings, (user.id, view))
    return row.settings if row else {}


def save(session: Session, user: User, view: str, settings: dict) -> None:
    _check_view(view)
    if len(json.dumps(settings)) > MAX_SETTINGS_LENGTH:
        raise BookkeepingError("That is too much to remember for one screen. Take some filters off.")
    session.merge(ViewSettings(user_id=user.id, view=view, settings=settings))


def _check_view(view: str) -> None:
    if view not in VIEWS:
        raise BookkeepingError(f'There is no screen called "{view}".')
