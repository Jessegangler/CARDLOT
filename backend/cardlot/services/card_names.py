"""Lots, sports, assigned-to and location names: capitals do not matter, so "JLJ EBay" and "JLJ EBAY" are one lot.

These names are typed by hand, and every screen groups and filters by the exact text. Keeping one spelling on the
cards means none of them has to compare names itself.
"""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import func, select, update
from sqlalchemy.orm import InstrumentedAttribute, Session

from .. import audit
from ..models import Card, User

NAME_COLUMNS = (Card.lot, Card.sport, Card.assigned_to, Card.location)


def use_one_spelling(session: Session, user: User | None = None) -> None:
    """Where names differ only in capitals or spaces, put the spelling most cards have on all of them. Call it after
    anything that sets these names. Each change is written to the audit log."""
    for column in NAME_COLUMNS:
        for kept, others in _spellings(session, column):
            for other in others:
                session.execute(update(Card).where(column == other).values({column: kept}))
                audit.log(session, user, "card.one_spelling", "card", "", f'{column.key}: "{other}" -> "{kept}"')


def _spellings(session: Session, column: InstrumentedAttribute[str]) -> list[tuple[str, list[str]]]:
    """Each name: the spelling to keep, without extra spaces, and the others in use."""
    # On a tie the spelling that was there first stays.
    most_used_first = (
        select(column).where(column != "").group_by(column).order_by(func.count().desc(), func.min(Card.id))
    )
    by_name: dict[str, list[str]] = defaultdict(list)
    for spelling in session.scalars(most_used_first):
        by_name[name_key(spelling)].append(spelling)
    kept_and_all = [(_tidy(spellings[0]), spellings) for spellings in by_name.values()]
    return [(kept, [other for other in spellings if other != kept]) for kept, spellings in kept_and_all]


def same_name(one: str, other: str) -> bool:
    return name_key(one) == name_key(other)


def name_key(name: str) -> str:
    """The same for every spelling of one name."""
    return _tidy(name).casefold()


def _tidy(name: str) -> str:
    return " ".join(name.split())
