"""The business calendar on the server (#150): events, their repeat rules and reminders, shared by every partner.

``happens_on`` works out the days an event happens on exactly as ``frontend/src/features/calendar/events.ts`` does, so
the server (for reminders) and the screen agree. Every partner sees and changes every event; the accountant only reads.
Each change writes the audit log. Deleting removes the whole series, as the screen says, by setting ``deleted_at``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError, NotFound
from ..models import CalendarEvent, EventReminder, Notification, ReminderSent, User, utcnow
from ..permissions import Permission, require
from . import business
from .notifications import CALENDAR_REMINDER

TYPES = ("show", "stream", "dead", "tax", "renew", "meet")
REPEATS = ("none", "weekly", "biweekly", "monthly", "quarterly", "yearly")
STOPS = ("never", "date", "count")
LONGEST_REMINDER_MINUTES = 60 * 24 * 60  # 60 days
# Event times typed on the calendar are on the business's own clock (services/business.py).
# An event with no start time reminds as if it started at the start of the working day.
DAY_STARTS = time(9, 0)
# A reminder that came due while the app was off still shows at the next start, unless its event is over by a day.
LATE_BY_AT_MOST = timedelta(days=1)


@dataclass
class EventFields:
    title: str
    type: str = "meet"
    start_date: date | None = None
    start_time: str = ""
    end_time: str = ""
    all_day: bool = False
    repeat: str = "none"
    weekdays: list[int] = field(default_factory=list)
    stop: str = "never"
    stop_date: date | None = None
    stop_count: int | None = None
    location: str = ""
    notes: str = ""
    reminders: list[tuple[str, int]] = field(default_factory=list)  # (username or "", minutes before)


def _js_weekday(day: date) -> int:
    """0 for Sunday, as JavaScript's getDay."""
    return (day.weekday() + 1) % 7


def _on_pattern(event: CalendarEvent, day: date) -> bool:
    start = event.start_date
    if day < start:
        return False
    if event.repeat == "none":
        return day == start
    if event.repeat == "weekly":
        return _js_weekday(day) in event.weekdays
    if event.repeat == "biweekly":
        return _js_weekday(day) in event.weekdays and ((day - start).days // 7) % 2 == 0
    if day.day != start.day:
        return False
    months_apart = day.month - start.month + 12
    if event.repeat == "quarterly":
        return months_apart % 3 == 0
    return event.repeat == "monthly" or months_apart % 12 == 0


def _used_up(event: CalendarEvent, day: date) -> bool:
    times, seen, each = event.stop_count or 0, 0, event.start_date
    while each < day:
        if _on_pattern(event, each):
            seen += 1
            if seen >= times:
                return True
        each += timedelta(days=1)
    return False


def happens_on(event: CalendarEvent, day: date) -> bool:
    if not _on_pattern(event, day):
        return False
    if event.repeat == "none" or event.stop == "never":
        return True
    if event.stop == "date":
        return event.stop_date is not None and day <= event.stop_date
    return not _used_up(event, day)


def days_between(event: CalendarEvent, first: date, last: date) -> list[date]:
    """The days from ``first`` to ``last`` that the event happens on."""
    days, each = [], max(first, event.start_date)
    while each <= last:
        if happens_on(event, each):
            days.append(each)
        each += timedelta(days=1)
    return days


def _checked(fields: EventFields) -> EventFields:
    fields.title = fields.title.strip()
    if not fields.title:
        raise BookkeepingError("Give the event a name.")
    if fields.start_date is None:
        raise BookkeepingError("Pick the day it starts.")
    if fields.type not in TYPES:
        raise BookkeepingError(f"An event's type is one of {', '.join(TYPES)}.")
    if fields.repeat not in REPEATS or fields.stop not in STOPS:
        raise BookkeepingError("That repeat isn't one the calendar knows.")
    if any(day not in range(7) for day in fields.weekdays):
        raise BookkeepingError("Weekdays go from 0 (Sunday) to 6 (Saturday).")
    if fields.repeat in ("weekly", "biweekly") and not fields.weekdays:
        raise BookkeepingError("Pick the weekdays it repeats on.")
    for text in (fields.start_time, fields.end_time):
        if text and (len(text) != 5 or text[2] != ":" or not (text[:2] + text[3:]).isdigit()):
            raise BookkeepingError("Give times as HH:MM, such as 14:30.")
    if fields.repeat != "none" and fields.stop == "date":
        if fields.stop_date is None:
            raise BookkeepingError("Pick the date it stops repeating.")
        if fields.stop_date < fields.start_date:
            raise BookkeepingError("It can't stop repeating before it starts.")
    if fields.repeat != "none" and fields.stop == "count" and not (1 <= (fields.stop_count or 0) <= 999):
        raise BookkeepingError("Type how many times it happens, from 1 to 999.")
    for _who, minutes in fields.reminders:
        if not 0 <= minutes <= LONGEST_REMINDER_MINUTES:
            raise BookkeepingError("A reminder can be from 0 minutes to 60 days before.")
    return fields


def load_event(session: Session, event_id: int) -> CalendarEvent:
    event = session.get(CalendarEvent, event_id)
    if event is None or event.deleted_at is not None:
        raise NotFound(f"There is no calendar event number {event_id}.")
    return event


def _fill(event: CalendarEvent, fields: EventFields) -> None:
    for name in (
        "title", "type", "start_date", "start_time", "end_time", "all_day", "repeat", "weekdays", "stop",
        "stop_date", "stop_count", "location", "notes",
    ):  # fmt: skip
        setattr(event, name, getattr(fields, name))
    if event.all_day:
        event.start_time = event.end_time = ""
    event.weekdays = sorted(set(event.weekdays))
    event.reminders = [EventReminder(username=who, minutes_before=minutes) for who, minutes in fields.reminders]


def events(session: Session) -> list[CalendarEvent]:
    query = select(CalendarEvent).where(CalendarEvent.deleted_at.is_(None)).order_by(CalendarEvent.start_date)
    return list(session.scalars(query))


def add_event(session: Session, user: User, fields: EventFields) -> CalendarEvent:
    require(user, "add calendar events", Permission.TEAM)
    event = CalendarEvent(created_by_id=user.id)
    _fill(event, _checked(fields))
    session.add(event)
    session.flush()
    audit.log(session, user, "calendar.add", "calendar_event", event.id, f"{event.title}, {event.start_date}")
    return event


def change_event(session: Session, user: User, event_id: int, fields: EventFields) -> CalendarEvent:
    """Saves the whole form again, as the screen sends it."""
    require(user, "change calendar events", Permission.TEAM)
    event = load_event(session, event_id)
    _fill(event, _checked(fields))
    session.flush()
    audit.log(session, user, "calendar.change", "calendar_event", event.id, f"{event.title}, {event.start_date}")
    return event


def delete_event(session: Session, user: User, event_id: int) -> None:
    """The whole series."""
    require(user, "delete calendar events", Permission.TEAM)
    event = load_event(session, event_id)
    event.deleted_at = utcnow()
    audit.log(session, user, "calendar.delete", "calendar_event", event.id, f"{event.title}, {event.start_date}")
    session.flush()


def _starts_at(event: CalendarEvent, day: date, zone: int) -> datetime:
    clock = DAY_STARTS
    if event.start_time and not event.all_day:
        hours, minutes = event.start_time.split(":")
        clock = time(int(hours), int(minutes))
    return us_time.at(zone, day, clock)


def _when_words(event: CalendarEvent, starts: datetime, now: datetime, zone: int) -> str:
    day = starts.date()
    today = us_time.local(zone, now).date()
    named = "today" if day == today else "tomorrow" if day == today + timedelta(days=1) else f"{day:%a %b} {day.day}"
    if event.all_day or not event.start_time:
        return named
    return f"{named} at {starts.strftime('%I:%M %p').lstrip('0')}"


def announce_reminders(session: Session, now: datetime) -> int:
    """Puts each reminder that has come due in the bell, once for each day of its event, for its partner or for
    everyone. One that came due while the app was off shows now. Gives back how many were new."""
    sent = 0
    zone = business.clock(session)
    for event in events(session):
        if not event.reminders:
            continue
        first = us_time.local(zone, now - LATE_BY_AT_MOST).date()
        longest = max(reminder.minutes_before for reminder in event.reminders)
        last = us_time.local(zone, now + timedelta(minutes=longest)).date()
        for day in days_between(event, first, last):
            starts = _starts_at(event, day, zone)
            for reminder in event.reminders:
                due = starts - timedelta(minutes=reminder.minutes_before)
                if not due <= now < starts + LATE_BY_AT_MOST:
                    continue
                said = select(ReminderSent.id).where(ReminderSent.reminder_id == reminder.id, ReminderSent.day == day)
                if session.scalar(said) is not None:
                    continue
                session.add(ReminderSent(reminder_id=reminder.id, day=day))
                where = f", {event.location}" if event.location else ""
                session.add(
                    Notification(
                        title=f"{event.title}: {_when_words(event, starts, now, zone)}{where}",
                        body=event.notes[:500],
                        screen="calendar",
                        kind=CALENDAR_REMINDER,
                        for_username=reminder.username,
                    )
                )
                sent += 1
    session.flush()
    return sent
