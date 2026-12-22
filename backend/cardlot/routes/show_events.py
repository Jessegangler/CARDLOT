"""GET /api/events: every card show and Whatnot stream, for the Events area. See services/show_events.py."""

from __future__ import annotations

from fastapi import APIRouter

from ..deps import CurrentUser, DbSession
from ..services import show_events

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get("")
def list_events(session: DbSession, _user: CurrentUser) -> list[show_events.Event]:
    return show_events.all_events(session)
