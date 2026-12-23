"""GET /api/events: every card show and Whatnot stream, for the Events area, with those that are only on the calendar
so far. See services/show_events.py and services/calendar_shows.py."""

from __future__ import annotations

from fastapi import APIRouter

from ..deps import CurrentUser, DbSession
from ..services import calendar_shows, show_events

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get("")
def list_events(session: DbSession, _user: CurrentUser) -> list[show_events.Event]:
    return calendar_shows.events_with_calendar(session)
