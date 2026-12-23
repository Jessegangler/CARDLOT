"""Events: every card show and Whatnot stream in one list (#273, Part 1). They stay in their own tables."""

from __future__ import annotations

import enum
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import CardShow, ShowResult, ShowStatus, WhatnotShow, as_utc
from .card_shows import sale_total_cents, standing_buys, standing_sales


class EventType(enum.StrEnum):
    CARD_SHOW = "card_show"
    WHATNOT = "whatnot"


class EventState(enum.StrEnum):
    PLANNED = "planned"
    OPEN = "open"
    DONE = "done"


@dataclass(frozen=True)
class Event:
    type: EventType
    id: int
    name: str
    date: date
    place: str
    state: EventState
    closed_at: datetime | None
    sales: int  # buyers at a card show, cards on a stream
    sold_cents: int
    bought: int  # buys and trades
    calendar_event_id: int | None = None  # only on the calendar so far (services/calendar_shows.py); ``id`` is then 0


def state_of(show: CardShow) -> EventState:
    if show.planned:
        return EventState.PLANNED
    return EventState.OPEN if show.closed_at is None else EventState.DONE


def state_of_stream(show: WhatnotShow) -> EventState:
    """A stream has no start button, so until its results are in it counts as planned."""
    return EventState.DONE if show.status == ShowStatus.DONE else EventState.PLANNED


def all_events(session: Session) -> list[Event]:
    """What is on now, then what is coming up (soonest first), then what is done (latest first)."""
    events = [_card_show(show) for show in session.scalars(select(CardShow))]
    events += [_stream(show) for show in session.scalars(select(WhatnotShow))]
    running = [each for each in events if each.state == EventState.OPEN]
    planned = sorted((each for each in events if each.state == EventState.PLANNED), key=lambda each: each.date)
    done = sorted((each for each in events if each.state == EventState.DONE), key=lambda each: each.date, reverse=True)
    return [*running, *planned, *done]


def _card_show(show: CardShow) -> Event:
    sales = standing_sales(show)
    return Event(
        type=EventType.CARD_SHOW,
        id=show.id,
        name=show.name,
        date=show.show_date,
        place=show.place,
        state=state_of(show),
        closed_at=show.closed_at and as_utc(show.closed_at),
        sales=len(sales),
        sold_cents=sum(map(sale_total_cents, sales)),
        bought=len(standing_buys(show)),
    )


def _stream(show: WhatnotShow) -> Event:
    sold = [row for row in show.cards if row.result == ShowResult.SOLD]
    return Event(
        type=EventType.WHATNOT,
        id=show.id,
        name=show.name,
        date=show.show_date,
        place="Whatnot",
        state=state_of_stream(show),
        closed_at=None,
        sales=len(sold),
        sold_cents=sum(row.sold_cents or 0 for row in sold),
        bought=0,
    )
