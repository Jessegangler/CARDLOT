"""Card shows and Whatnot streams on the calendar, and calendar events in Events: one event, never two (#150, #273).

A calendar event of type ``show`` becomes a card show when someone opens it to start it: a planned show linked by
``calendar_event_id`` and ``event_date``, because an event can repeat. Until it has started, the show follows the event
and the other way round. A show that was started is never touched by what happens to its event.

A stream has no such link. There is one stream a day, so a Whatnot show and a ``stream`` event on the same day are the
same one.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError
from ..models import CalendarEvent, CardShow, User, WhatnotShow, utcnow
from . import calendar_events, card_shows
from .ledger import require_writer
from .show_events import Event, EventState, EventType, all_events, state_of, state_of_stream

SHOW, STREAM = "show", "stream"
# How far ahead Events looks for calendar events. Of one that repeats, only the next day is shown.
LOOK_AHEAD = timedelta(days=90)


@dataclass(frozen=True)
class OnCalendar:
    """A card show or stream, for the calendar. ``calendar_event_id`` is the event it belongs to on ``day``; None when
    it was made in Events, or its event was moved or deleted after the show had started."""

    type: str
    id: int
    name: str
    place: str
    day: date
    state: EventState
    calendar_event_id: int | None


def today() -> date:
    return us_time.local(us_time.EASTERN, utcnow()).date()


def on_calendar(session: Session) -> list[OnCalendar]:
    found = []
    for show in session.scalars(select(CardShow).order_by(CardShow.id)):
        event = _event_of(session, show)
        day = show.event_date if event else show.show_date
        found.append(OnCalendar(SHOW, show.id, show.name, show.place, day, state_of(show), event.id if event else None))
    streams = [event for event in calendar_events.events(session) if event.type == STREAM]
    for stream in session.scalars(select(WhatnotShow).order_by(WhatnotShow.id)):
        event = next((each for each in streams if calendar_events.happens_on(each, stream.show_date)), None)
        state = state_of_stream(stream)
        found.append(
            OnCalendar(STREAM, stream.id, stream.name, "", stream.show_date, state, event.id if event else None)
        )
    return found


def _event_of(session: Session, show: CardShow) -> CalendarEvent | None:
    """The calendar event the show belongs to, if it still is a show and still happens on that day."""
    if show.calendar_event_id is None or show.event_date is None:
        return None
    event = session.get(CalendarEvent, show.calendar_event_id)
    if event is None or event.deleted_at is not None or event.type != SHOW:
        return None
    return event if calendar_events.happens_on(event, show.event_date) else None


def _linked(session: Session, event_id: int) -> list[CardShow]:
    return list(session.scalars(select(CardShow).where(CardShow.calendar_event_id == event_id)))


def show_for(session: Session, user: User, event_id: int, day: date) -> CardShow:
    """The card show of an event on one of its days, planned with the event's name, date and place if there is none yet.
    Starting it, with the cash in the box, is done on the show's own page."""
    require_writer(user, "start card shows")
    event = calendar_events.load_event(session, event_id)
    if event.type != SHOW:
        raise BookkeepingError(f"'{event.title}' isn't a card show.")
    if not calendar_events.happens_on(event, day):
        raise BookkeepingError(f"'{event.title}' isn't on {day:%B} {day.day}.")
    linked = _linked(session, event_id)
    for show in linked:
        if show.event_date == day:
            return show
    show = card_shows.plan_show(
        session,
        user,
        client_id=f"calendar-{event_id}-{day}-{len(linked)}",  # two clicks at once make one
        name=event.title,
        show_date=day,
        place=event.location,
    )
    show.calendar_event_id, show.event_date = event_id, day
    session.flush()
    return show


# Keeping the two together. A show that has started stays as it is.


def event_changed(session: Session, user: User, event: CalendarEvent) -> None:
    for show in _linked(session, event.id):
        if not show.planned:
            continue
        if event.type == SHOW and event.repeat == "none":
            show.event_date = event.start_date
        if event.type != SHOW or not calendar_events.happens_on(event, show.event_date):
            card_shows.drop_plan(session, user, show)
            continue
        card_shows.change_plan(session, user, show, name=event.title, show_date=show.event_date, place=event.location)


def event_deleted(session: Session, user: User, event_id: int) -> None:
    for show in _linked(session, event_id):
        if show.planned:
            card_shows.drop_plan(session, user, show)


def plan_made(session: Session, show: CardShow) -> None:
    """A show planned in Events that is on the calendar already, by its name and day, is that one."""
    if show.calendar_event_id is not None:
        return
    for event in calendar_events.events(session):
        same = event.type == SHOW and event.title.strip().lower() == show.name.strip().lower()
        if same and calendar_events.happens_on(event, show.show_date):
            if not any(other.event_date == show.show_date for other in _linked(session, event.id)):
                show.calendar_event_id, show.event_date = event.id, show.show_date
                session.flush()
                return


def plan_changed(session: Session, user: User, show: CardShow) -> None:
    """Its event gets the same name, day and place. One day of a repeating event only changes the show."""
    event = _event_of(session, show)
    if event is None or event.repeat != "none":
        return
    event.title, event.start_date, event.location = show.name, show.show_date, show.place
    show.event_date = show.show_date
    audit.log(session, user, "calendar.change", "calendar_event", event.id, f"{event.title}, {event.start_date}")
    session.flush()


def drop_plan(session: Session, user: User, show: CardShow) -> None:
    """Deleting the planned show deletes its event, unless the event repeats: that one stays on the calendar."""
    event = _event_of(session, show)
    card_shows.drop_plan(session, user, show)
    if event is not None and event.repeat == "none":
        calendar_events.delete_event(session, user, event.id)


# Events


def events_with_calendar(session: Session) -> list[Event]:
    """Everything in Events, with what is only on the calendar so far among what is coming up."""
    listed = all_events(session)
    first, last = today(), today() + LOOK_AHEAD
    taken = {(show.calendar_event_id, show.event_date) for show in session.scalars(select(CardShow))}
    stream_days = {event.date for event in listed if event.type == EventType.WHATNOT}
    coming = []
    for event in calendar_events.events(session):
        if event.type not in (SHOW, STREAM):
            continue
        days = calendar_events.days_between(event, first, last)
        free = [day for day in days if ((event.id, day) not in taken if event.type == SHOW else day not in stream_days)]
        if free:
            coming.append(_only_on_calendar(event, free[0]))
    planned = sorted([*(each for each in listed if each.state == EventState.PLANNED), *coming], key=lambda e: e.date)
    return [
        *(each for each in listed if each.state == EventState.OPEN),
        *planned,
        *(each for each in listed if each.state == EventState.DONE),
    ]


def _only_on_calendar(event: CalendarEvent, day: date) -> Event:
    is_show = event.type == SHOW
    return Event(
        type=EventType.CARD_SHOW if is_show else EventType.WHATNOT,
        id=0,
        name=event.title,
        date=day,
        place=event.location if is_show else "Whatnot",
        state=EventState.PLANNED,
        closed_at=None,
        sales=0,
        sold_cents=0,
        bought=0,
        calendar_event_id=event.id,
    )
