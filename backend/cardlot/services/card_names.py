"""Lots, sports, assigned-to and location names: capitals do not matter, so "JLJ EBay" and "JLJ EBAY" are one lot.

These names are typed by hand, and every screen groups and filters by the exact text. Keeping one spelling on the
cards means none of them has to compare names itself.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence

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


def use_spellings_in_use(session: Session, cards: Sequence[Card]) -> None:
    """For new cards that aren't saved yet: each name as the cards already in spell it, or else as most of the new ones
    do. The cards already in never change, so an import can be undone without a trace."""
    for column in NAME_COLUMNS:
        kept = {name_key(name): name for name, _others in _spellings(session, column)}
        new = Counter(getattr(card, column.key) for card in cards if getattr(card, column.key))
        for spelling, _times in new.most_common():
            kept.setdefault(name_key(spelling), _tidy(spelling))
        for card in cards:
            if getattr(card, column.key):
                setattr(card, column.key, kept[name_key(getattr(card, column.key))])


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
