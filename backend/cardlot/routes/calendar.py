"""The business calendar (#150): /api/calendar/events. Every partner sees and changes every event."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import CalendarEvent
from ..services import calendar_events, calendar_shows
from ..services.calendar_events import EventFields

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


class ReminderIO(BaseModel):
    username: str = Field(default="", max_length=80)  # empty for everyone
    minutes_before: int


class EventIn(BaseModel):
    title: str = Field(max_length=120)
    type: str = "meet"
    start_date: date
    start_time: str = Field(default="", max_length=5)
    end_time: str = Field(default="", max_length=5)
    all_day: bool = False
    repeat: str = "none"
    weekdays: list[int] = Field(default_factory=list, max_length=7)
    stop: str = "never"
    stop_date: date | None = None
    stop_count: int | None = None
    location: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=4000)
    reminders: list[ReminderIO] = Field(default_factory=list, max_length=10)

    def fields(self) -> EventFields:
        values = self.model_dump(exclude={"reminders"})
        return EventFields(**values, reminders=[(each.username, each.minutes_before) for each in self.reminders])


class EventOut(EventIn):
    id: int
    created_at: datetime

    @classmethod
    def of(cls, event: CalendarEvent) -> EventOut:
        names = [name for name in EventIn.model_fields if name != "reminders"]
        return cls(
            id=event.id,
            created_at=event.created_at,
            reminders=[ReminderIO(username=r.username, minutes_before=r.minutes_before) for r in event.reminders],
            **{name: getattr(event, name) for name in names},
        )


@router.get("/events")
def list_events(session: DbSession, _user: CurrentUser) -> list[EventOut]:
    """Every event and its repeat rule. The screen works out the days (``calendar/events.ts``)."""
    return [EventOut.of(event) for event in calendar_events.events(session)]


@router.post("/events", status_code=201)
def add_event(body: EventIn, session: DbSession, user: CurrentUser) -> EventOut:
    event = calendar_events.add_event(session, user, body.fields())
    session.commit()
    return EventOut.of(event)


@router.patch("/events/{event_id}")
def change_event(event_id: int, body: EventIn, session: DbSession, user: CurrentUser) -> EventOut:
    event = calendar_events.change_event(session, user, event_id, body.fields())
    calendar_shows.event_changed(session, user, event)
    session.commit()
    return EventOut.of(event)


@router.delete("/events/{event_id}")
def delete_event(event_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    calendar_shows.event_deleted(session, user, event_id)
    calendar_events.delete_event(session, user, event_id)
    session.commit()
    return {"deleted": True}


@router.get("/shows")
def list_shows(session: DbSession, _user: CurrentUser) -> list[calendar_shows.OnCalendar]:
    """Every card show and Whatnot stream with its day, and the calendar event it belongs to, if any."""
    return calendar_shows.on_calendar(session)


class DayIn(BaseModel):
    day: date


class ShowIdOut(BaseModel):
    show_id: int


@router.post("/events/{event_id}/show")
def show_of_event(event_id: int, body: DayIn, session: DbSession, user: CurrentUser) -> ShowIdOut:
    """ "Start this show": the card show of the event on that day, made with its name, date and place if there is none.
    Its own page asks for the cash and starts it."""
    show = calendar_shows.show_for(session, user, event_id, body.day)
    session.commit()
    return ShowIdOut(show_id=show.id)
