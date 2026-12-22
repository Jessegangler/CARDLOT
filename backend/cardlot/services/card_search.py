"""The inventory database's search box, filters and sorting (blueprint page 7, 'Search and quick filters').

It all happens in the database, so it covers every card and not only the ones a screen has loaded.
"""

from __future__ import annotations

import enum
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import ColumnElement, Float, Select, case, cast, func, literal, or_, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from ..models import Card, CardStatus
from .text_search import contains_text

# Several players on one card are saved in one column with this between them (imports/card_title.py).
PLAYER_SEPARATOR = ", "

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
    PLAYER = "player"
    TEAM = "team"
    YEAR = "year"
    MANUFACTURER = "manufacturer"
    SET_NAME = "set_name"
    CARD_NUMBER = "card_number"
    INSERT_NAME = "insert_name"
    VARIATION = "variation"
    GRADER = "grader"
    GRADE = "grade"
    IS_ROOKIE = "is_rookie"
    IS_AUTOGRAPHED = "is_autographed"
    IS_RELIC = "is_relic"
    IS_COLOR_MATCH = "is_color_match"
    IS_NUMBER_MATCH = "is_number_match"
    LISTED_DATE = "listed_date"
    TIMES_SHOWN = "times_shown"


@dataclass(frozen=True)
class CardFilters:
    """Every filter that is set must match.

    ``values`` goes by column name: any one of the values may match, and "" means not filled in.
    ``flags`` goes by column name too: the card's box must be ticked, or must not be.
    ``numbered`` is whether the card has a print run, such as /299."""

    search: str = ""
    statuses: list[CardStatus] = field(default_factory=list)
    values: dict[str, list[str]] = field(default_factory=dict)
    flags: dict[str, bool] = field(default_factory=dict)
    numbered: bool | None = None
    cost_min_cents: int | None = None
    cost_max_cents: int | None = None
    listed_price_min_cents: int | None = None
    listed_price_max_cents: int | None = None
    purchased_from: date | None = None
    purchased_to: date | None = None
    listed_from: date | None = None
    listed_to: date | None = None


@dataclass(frozen=True)
class FilterChoices:
    """The values cards have now, for the filter panel. "" is there when some cards have none filled in."""

    sports: list[str]
    lots: list[str]
    assigned_to: list[str]
    locations: list[str]
    players: list[str]
    teams: list[str]
    years: list[str]
    manufacturers: list[str]
    set_names: list[str]
    card_numbers: list[str]
    insert_names: list[str]
    variations: list[str]
    graders: list[str]
    grades: list[str]


def matching_cards(filters: CardFilters) -> Select[tuple[Card]]:
    # Each word may be anywhere, so "topps judge" finds "2025 Topps Heritage - Aaron Judge".
    conditions = [
        contains_text(word, Card.serial, Card.description, Card.lot, Card.player) for word in filters.search.split()
    ]
    if filters.statuses:
        conditions.append(Card.status.in_(filters.statuses))
    for name, values in filters.values.items():
        if name == Card.player.key and values:
            conditions.append(or_(*map(_has_player, values)))
        elif values:
            conditions.append(getattr(Card, name).in_(values))
    conditions += [getattr(Card, name).is_(ticked) for name, ticked in filters.flags.items()]
    if filters.numbered is not None:
        conditions.append(Card.print_run != "" if filters.numbered else Card.print_run == "")
    for column, lowest, highest in (
        (Card.cost_cents, filters.cost_min_cents, filters.cost_max_cents),
        (Card.listed_price_cents, filters.listed_price_min_cents, filters.listed_price_max_cents),
        (Card.purchase_date, filters.purchased_from, filters.purchased_to),
        (Card.listed_date, filters.listed_from, filters.listed_to),
    ):
        if lowest is not None:
            conditions.append(column >= lowest)
        if highest is not None:
            conditions.append(column <= highest)
    return select(Card).where(*conditions)


def _has_player(name: str) -> ColumnElement[bool]:
    """The card names this player, alone or with others."""
    if not name:
        return Card.player == ""
    everyone = literal(PLAYER_SEPARATOR) + Card.player + PLAYER_SEPARATOR
    return everyone.contains(f"{PLAYER_SEPARATOR}{name}{PLAYER_SEPARATOR}", autoescape=True)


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
    if sort == CardSort.GRADE:
        return func.nullif(cast(Card.grade, Float), 0)  # 10 is above 9.5; words like "Authentic" go last
    column: InstrumentedAttribute = getattr(Card, sort.value)
    if column.type.python_type is str:
        return func.nullif(func.lower(column), "")
    return column


def filter_choices(session: Session) -> FilterChoices:
    def values(column: InstrumentedAttribute[str]) -> list[str]:
        return sorted(session.scalars(select(column).distinct()), key=str.lower)

    players = {name for together in values(Card.player) for name in together.split(PLAYER_SEPARATOR)}
    return FilterChoices(
        sports=values(Card.sport),
        lots=values(Card.lot),
        assigned_to=values(Card.assigned_to),
        locations=values(Card.location),
        players=sorted(players, key=str.lower),
        teams=values(Card.team),
        years=values(Card.year),
        manufacturers=values(Card.manufacturer),
        set_names=values(Card.set_name),
        card_numbers=values(Card.card_number),
        insert_names=values(Card.insert_name),
        variations=values(Card.variation),
        graders=values(Card.grader),
        grades=values(Card.grade),
    )
