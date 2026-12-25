"""What the business uses (#492), for Settings › My business › What we use. Turning something off only hides its pages
and buttons: nothing is deleted, no figure changes, and the server still answers. Who may do what is permissions.py.

A page or button names its feature in frontend/src/lib/features.ts. A feature comes on this list once its hiding is
built, so no switch does nothing.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import (
    BusinessChoice,
    Card,
    CardShow,
    CardStatus,
    Channel,
    EbayConnection,
    Payout,
    PayoutStatus,
    ShowStatus,
    StillLiveOnEbay,
    Todo,
    User,
    WhatnotShow,
)
from ..permissions import Permission, require
from . import business_choices, consignments, low_value_cards, waiting_sales

FEATURES_OFF = "features_off"


def _counted(number: int, one: str, more: str) -> list[str]:
    return [f"{number} {one if number == 1 else more}"] if number else []


def _count(session: Session, *where) -> int:
    return session.scalar(select(func.count()).where(*where)) or 0


def _payouts(session: Session, channel: Channel, name: str) -> list[str]:
    waiting = _count(session, Payout.channel == channel, Payout.status != PayoutStatus.RECONCILED)
    return _counted(waiting, f"{name} payout isn't matched", f"{name} payouts aren't matched")


def _ebay(session: Session) -> list[str]:
    ended = _count(session, StillLiveOnEbay.ended_at.is_(None))
    is_connected = session.scalar(select(EbayConnection.id).limit(1)) is not None
    return [
        *_counted(_count(session, Card.status == CardStatus.LISTED), "card is listed", "cards are listed"),
        *_counted(ended, "old listing has to be ended on eBay", "old listings have to be ended on eBay"),
        *_payouts(session, Channel.EBAY, "eBay"),
        *(["eBay is still connected, so its sales keep coming in"] if is_connected else []),
    ]


def _whatnot(session: Session) -> list[str]:
    streams = _count(session, WhatnotShow.status == ShowStatus.OPEN)
    return [
        *_counted(streams, "stream waits for its results", "streams wait for their results"),
        *_payouts(session, Channel.WHATNOT, "Whatnot"),
    ]


def _in_person(session: Session) -> list[str]:
    return _counted(_count(session, CardShow.closed_at.is_(None)), "card show isn't closed", "card shows aren't closed")


def _grading(session: Session) -> list[str]:
    return _counted(
        _count(session, Card.status == CardStatus.AT_GRADER), "card is at a grader", "cards are at a grader"
    )


def _consignment(session: Session) -> list[str]:
    cards = sum(consignments.is_open(row) for deal in consignments.all_consignments(session) for row in deal.cards)
    cards += sum(low_value_cards.pool(session, pile_id=pile.id).cards for pile in consignments.their_piles(session))
    return _counted(cards, "card is on consignment", "cards are on consignment")


def _low_value(session: Session) -> list[str]:
    left = sum(pile.cards for pile in low_value_cards.each_pile(session).values())  # someone else's too
    return _counted(left, "low-value card is left", "low-value cards are left")


def _direct(session: Session) -> list[str]:
    waiting = len(waiting_sales.waiting(session))
    return _counted(waiting, "sale waits for its payment", "sales wait for their payment")


def _todos(session: Session) -> list[str]:
    waiting = _count(session, Todo.done_at.is_(None), Todo.deleted_at.is_(None))
    return _counted(waiting, "to-do isn't done", "to-dos aren't done")


def _nothing(_session: Session) -> list[str]:
    return []


# Each feature's name, and what is still open in it, in words.
FEATURES: dict[str, tuple[str, Callable[[Session], list[str]]]] = {
    "ebay": ("eBay", _ebay),
    "whatnot": ("Whatnot", _whatnot),
    "in_person": ("Selling in person", _in_person),
    "direct": ("Direct sales", _direct),
    "trades": ("Trades", _nothing),
    "grading": ("Grading", _grading),
    "consignment": ("Consignment", _consignment),
    "low_value": ("Low-value cards", _low_value),
    "youtube": ("YouTube", _nothing),
    "mileage": ("Mileage", _nothing),
    "todos": ("To-dos and sticky notes", _todos),
}


@dataclass(frozen=True)
class Feature:
    key: str
    name: str
    on: bool
    still_open: list[str]


def turned_off(session: Session) -> list[str]:
    row = session.get(BusinessChoice, FEATURES_OFF)
    return row.value if row else []


def all_features(session: Session) -> list[Feature]:
    off = turned_off(session)
    return [Feature(key, name, key not in off, still_open(session)) for key, (name, still_open) in FEATURES.items()]


def switch(session: Session, user: User | None, key: str, on: bool) -> None:
    require(user, "change what the business uses", Permission.BUSINESS)
    if key not in FEATURES:
        raise BookkeepingError("CARDLOT has no such part to turn on or off.")
    off = [each for each in turned_off(session) if each != key] + ([] if on else [key])
    said = f"list of what we use: {FEATURES[key][0]} is {'on' if on else 'off'}"
    business_choices.save(session, user, FEATURES_OFF, off, said)
