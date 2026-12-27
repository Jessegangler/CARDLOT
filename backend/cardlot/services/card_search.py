"""The inventory database's search box, filters and sorting (blueprint page 7, 'Search and quick filters').

It all happens in the database, so it covers every card and not only the ones a screen has loaded.
"""

from __future__ import annotations

import enum
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import ColumnElement, Float, Select, Text, case, cast, false, func, literal, or_, select, true
from sqlalchemy import column as named
from sqlalchemy.orm import InstrumentedAttribute, Session
from sqlalchemy.sql.selectable import TableValuedAlias

from ..errors import PermissionDenied
from ..models import Card, CardStatus
from .cards import GONE_STATUSES
from .import_names import came_in_with, names_with_cards
from .text_search import contains_text

# Several players on one card are saved in one column with this between them (imports/card_title.py).
PLAYER_SEPARATOR = ", "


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
    KIND = "kind"
    LANGUAGE = "language"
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
    ``numbered`` is whether the card has a print run, such as /299.
    ``imports`` are names of spreadsheet imports (#481), and "" the cards that came in another way.
    ``extra_field`` is a column of someone's own spreadsheet (#433): the card has it, and ``extra_contains`` is in it.
    Without a name, any of them may have it."""

    search: str = ""
    statuses: list[CardStatus] = field(default_factory=list)
    values: dict[str, list[str]] = field(default_factory=dict)
    flags: dict[str, bool] = field(default_factory=dict)
    imports: list[str] = field(default_factory=list)
    numbered: bool | None = None
    cost_min_cents: int | None = None
    cost_max_cents: int | None = None
    listed_price_min_cents: int | None = None
    listed_price_max_cents: int | None = None
    purchased_from: date | None = None
    purchased_to: date | None = None
    listed_from: date | None = None
    listed_to: date | None = None
    extra_field: str = ""
    extra_contains: str = ""


@dataclass(frozen=True)
class FilterChoices:
    """The values cards have now, for the filter panel. "" is there when some cards have none filled in."""

    kinds: list[str]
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
    languages: list[str]
    imports: list[str]  # names of spreadsheet imports; none when no card came in with one
    extra_fields: list[str]  # their names; none when no card has any


def check_shows_no_cost(filters: CardFilters, sort: CardSort) -> None:
    """For someone who may not see costs. Refused and not left out: cards would be shown as if they matched."""
    by_cost = filters.cost_min_cents is not None or filters.cost_max_cents is not None or sort == CardSort.COST
    if by_cost or filters.extra_field or filters.extra_contains.strip():
        raise PermissionDenied(
            "You can't search or sort by what a card cost, or by the extra columns of a spreadsheet."
        )


def matching_cards(filters: CardFilters, *, with_extra_fields: bool) -> Select[tuple[Card]]:
    """``with_extra_fields``: look for the words of ``search`` there too. They can hold costs (#582), so not for someone
    who may not see those."""
    # Each word may be anywhere, so "topps judge" finds "2025 Topps Heritage - Aaron Judge".
    conditions = [
        or_(
            contains_text(word, Card.serial, Card.description, Card.lot, Card.player),
            _has_extra(contains=word) if with_extra_fields else false(),
        )
        for word in filters.search.split()
    ]
    if filters.statuses:
        conditions.append(Card.status.in_(filters.statuses))
    for name, values in filters.values.items():
        if name == Card.player.key and values:
            conditions.append(or_(*map(_has_player, values)))
        elif values:
            conditions.append(getattr(Card, name).in_(values))
    conditions += [getattr(Card, name).is_(ticked) for name, ticked in filters.flags.items()]
    if filters.imports:
        conditions.append(came_in_with(filters.imports))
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
    if filters.extra_field or filters.extra_contains.strip():
        conditions.append(_has_extra(filters.extra_field, filters.extra_contains.strip()))
    return select(Card).where(*conditions)


def _has_extra(name: str = "", contains: str = "") -> ColumnElement[bool]:
    """Looks in the words of the extra fields, not in their names: else "mood" would find every card of that sheet."""
    each = _extra_fields()
    conditions = [each.c.key == name] if name else []
    if contains:
        conditions.append(contains_text(contains, each.c.value))
    return select(literal(1)).select_from(each).where(*conditions).correlate(Card).exists()


def _extra_fields() -> TableValuedAlias:
    """The extra fields of a card as rows. SQLite reads the JSON, so an accent in it is found too."""
    return func.json_each(Card.extra_fields).table_valued(named("key", Text), named("value", Text), name="extra")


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
        kinds=values(Card.kind),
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
        languages=values(Card.language),
        imports=names_with_cards(session),
        extra_fields=_extra_field_names(session),
    )


def _extra_field_names(session: Session) -> list[str]:
    each = _extra_fields()
    names = select(each.c.key).select_from(Card).join(each, true()).where(Card.extra_fields.is_not(None)).distinct()
    return sorted(session.scalars(names), key=str.lower)
