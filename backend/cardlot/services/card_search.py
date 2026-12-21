"""The inventory database's search box, filters and sorting (blueprint page 7, 'Search and quick filters').

It all happens in the database, so it covers every card and not only the ones a screen has loaded.
"""

from __future__ import annotations

import enum
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import ColumnElement, Select, case, func, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from ..models import Card, CardStatus
from .text_search import contains_text

GONE_STATUSES = (CardStatus.SOLD, CardStatus.LOST)


class CardSort(enum.StrEnum):
    """The card table's columns."""

    SERIAL = "serial"
    DESCRIPTION = "description"
    STATUS = "status"
    SPORT = "sport"
    LOT = "lot"
    ASSIGNED_TO = "assigned_to"
    LOCATION = "location"
    PURCHASE_DATE = "purchase_date"
    COST = "cost_cents"
    LISTED_PRICE = "listed_price_cents"
    DAYS_IN_STOCK = "days_in_stock"


@dataclass(frozen=True)
class CardFilters:
    """Every filter that is set must match. In the lists any one value may match, and "" means not filled in."""

    search: str = ""
    statuses: list[CardStatus] = field(default_factory=list)
    sports: list[str] = field(default_factory=list)
    lots: list[str] = field(default_factory=list)
    assigned_to: list[str] = field(default_factory=list)
    locations: list[str] = field(default_factory=list)
    cost_min_cents: int | None = None
    cost_max_cents: int | None = None
    listed_price_min_cents: int | None = None
    listed_price_max_cents: int | None = None
    purchased_from: date | None = None
    purchased_to: date | None = None


@dataclass(frozen=True)
class FilterChoices:
    """The values cards have now, for the filter drop-downs. "" is there when some cards have none filled in."""

    sports: list[str]
    lots: list[str]
    assigned_to: list[str]
    locations: list[str]


def matching_cards(filters: CardFilters) -> Select[tuple[Card]]:
    # Each word may be anywhere, so "topps judge" finds "2025 Topps Heritage - Aaron Judge".
    conditions = [contains_text(word, Card.serial, Card.description, Card.lot) for word in filters.search.split()]
    if filters.statuses:
        conditions.append(Card.status.in_(filters.statuses))
    for column, values in (
        (Card.sport, filters.sports),
        (Card.lot, filters.lots),
        (Card.assigned_to, filters.assigned_to),
        (Card.location, filters.locations),
    ):
        if values:
            conditions.append(column.in_(values))
    for column, lowest, highest in (
        (Card.cost_cents, filters.cost_min_cents, filters.cost_max_cents),
        (Card.listed_price_cents, filters.listed_price_min_cents, filters.listed_price_max_cents),
        (Card.purchase_date, filters.purchased_from, filters.purchased_to),
    ):
        if lowest is not None:
            conditions.append(column >= lowest)
        if highest is not None:
            conditions.append(column <= highest)
    return select(Card).where(*conditions)


def in_order(cards: Select[tuple[Card]], sort: CardSort, descending: bool) -> Select[tuple[Card]]:
    """Blanks go last whichever way a column is sorted; ties go by serial."""
    value = _sort_value(sort)
    if sort == CardSort.DAYS_IN_STOCK:
        descending = not descending  # the longest in stock has the earliest purchase date
    direction = value.desc() if descending else value.asc()
    return cards.order_by(direction.nulls_last(), Card.serial)


def _sort_value(sort: CardSort) -> ColumnElement:
    if sort == CardSort.STATUS:
        return case(*((Card.status == status, place) for place, status in enumerate(CardStatus)))
    if sort == CardSort.DAYS_IN_STOCK:
        return case((Card.status.in_(GONE_STATUSES), None), else_=Card.purchase_date)
    column: InstrumentedAttribute = getattr(Card, sort.value)
    if column.type.python_type is str:
        return func.nullif(func.lower(column), "")
    return column


def filter_choices(session: Session) -> FilterChoices:
    def values(column: InstrumentedAttribute[str]) -> list[str]:
        return sorted(session.scalars(select(column).distinct()), key=str.lower)

    return FilterChoices(
        sports=values(Card.sport),
        lots=values(Card.lot),
        assigned_to=values(Card.assigned_to),
        locations=values(Card.location),
    )
