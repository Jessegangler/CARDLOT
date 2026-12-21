"""Cards for the inventory screens: /api/inventory/cards (issues 16 and 49), and the dashboard's /summary.

Cards are created by bookkeeping events (purchase, trade, contribution), and their cost, status and Whatnot
showings move only through events (sale, grading, Whatnot results). The details a person keeps by hand
(description, sport, lot, dates, listed price, who has it and where it is) are edited here.
"""

from __future__ import annotations

from dataclasses import asdict
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Card, CardStatus, User
from ..services.card_names import use_one_spelling
from ..services.card_search import CardFilters, CardSort, filter_choices, in_order, matching_cards
from ..services.cards import sold_in_app
from ..services.inventory_summary import inventory_summary
from ..services.ledger import require_writer
from ..services.text_search import contains_text, match_rank
from .events import CardOut

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

MAX_CARDS_PER_PAGE = 500
SUGGESTIONS_SHOWN = 8
MAX_TITLE_SUGGESTIONS = 100
# Anything shorter would match far too many titles.
SHORTEST_PLAYER_NAME = 3
TOTAL_COUNT_HEADER = "X-Total-Count"


@router.get("/summary")
def get_summary(session: DbSession, _user: CurrentUser) -> dict:
    """The inventory dashboard's figures, as of today. See services/inventory_summary.py for the fields."""
    return asdict(inventory_summary(session, date.today()))


def _card_filters(
    status: Annotated[list[CardStatus] | None, Query()] = None,
    search: str = "",
    sport: Annotated[list[str] | None, Query()] = None,
    lot: Annotated[list[str] | None, Query()] = None,
    assigned_to: Annotated[list[str] | None, Query()] = None,
    location: Annotated[list[str] | None, Query()] = None,
    cost_min_cents: int | None = None,
    cost_max_cents: int | None = None,
    listed_price_min_cents: int | None = None,
    listed_price_max_cents: int | None = None,
    purchased_from: date | None = None,
    purchased_to: date | None = None,
) -> CardFilters:
    return CardFilters(
        search=search,
        statuses=status or [],
        sports=sport or [],
        lots=lot or [],
        assigned_to=assigned_to or [],
        locations=location or [],
        cost_min_cents=cost_min_cents,
        cost_max_cents=cost_max_cents,
        listed_price_min_cents=listed_price_min_cents,
        listed_price_max_cents=listed_price_max_cents,
        purchased_from=purchased_from,
        purchased_to=purchased_to,
    )


@router.get("/cards")
def list_cards(
    response: Response,
    session: DbSession,
    _user: CurrentUser,
    filters: Annotated[CardFilters, Depends(_card_filters)],
    sort: CardSort = CardSort.SERIAL,
    descending: bool = False,
    limit: Annotated[int, Query(ge=1, le=MAX_CARDS_PER_PAGE)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[CardOut]:
    """The cards that match every filter. ``status``, ``sport``, ``lot``, ``assigned_to`` and ``location`` can repeat
    (``?status=hold&status=listed`` = cards in stock) and an empty one means not filled in. Each word of ``search``
    must be in the serial, description or lot, ignoring case. The ``X-Total-Count`` header holds how many cards
    match in all, for "showing 100 of 562"."""
    matching = matching_cards(filters)
    response.headers[TOTAL_COUNT_HEADER] = str(session.scalar(select(func.count()).select_from(matching.subquery())))
    page = in_order(matching, sort, descending).limit(limit).offset(offset)
    return [CardOut.of(card) for card in session.scalars(page)]


class TitleSuggestion(BaseModel):
    """A card title for the search box's dropdown, and how many cards have that title."""

    title: str
    cards: int


# Declared before /cards/{card_id}, which would otherwise take "title-suggestions" as a card id.
@router.get("/cards/title-suggestions")
def suggest_titles(
    session: DbSession,
    _user: CurrentUser,
    search: str = "",
    status: Annotated[list[CardStatus] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_TITLE_SUGGESTIONS)] = SUGGESTIONS_SHOWN,
) -> list[TitleSuggestion]:
    """The card titles that best match what has been typed so far. A match at the start of the title or of a word
    comes before one inside a word; then the title with the most cards comes first."""
    text = search.strip()
    if not text:
        return []
    cards = func.count()
    titles = select(Card.description, cards).where(contains_text(text, Card.description)).group_by(Card.description)
    if status:
        titles = titles.where(Card.status.in_(status))
    best_first = titles.order_by(match_rank(text, Card.description), cards.desc(), Card.description)
    rows = session.execute(best_first.limit(limit))
    return [TitleSuggestion(title=title, cards=count) for title, count in rows]


@router.get("/cards/filter-choices")
def get_filter_choices(session: DbSession, _user: CurrentUser) -> dict:
    """What the filter drop-downs offer: ``{sports, lots, assigned_to, locations}``."""
    return asdict(filter_choices(session))


class CardSuggestion(BaseModel):
    """One card for the dropdown under a serial box."""

    serial: str
    description: str


# Also declared before /cards/{card_id}.
@router.get("/cards/suggestions")
def suggest_cards(
    session: DbSession,
    _user: CurrentUser,
    search: str = "",
    status: Annotated[list[CardStatus] | None, Query()] = None,
) -> list[CardSuggestion]:
    """The cards that best match a serial, the last digits of one, or part of the title. A serial that starts or ends
    with the text comes first ("412" finds CL-000412), then titles in the order of ``suggest_titles``."""
    text = search.strip()
    if not text:
        return []
    cards = select(Card).where(contains_text(text, Card.serial, Card.description))
    if status:
        cards = cards.where(Card.status.in_(status))
    serial_fits = or_(Card.serial.istartswith(text, autoescape=True), Card.serial.iendswith(text, autoescape=True))
    best_first = cards.order_by(serial_fits.desc(), match_rank(text, Card.description), Card.serial)
    found = session.scalars(best_first.limit(SUGGESTIONS_SHOWN))
    return [CardSuggestion(serial=card.serial, description=card.description) for card in found]


@router.get("/contents")
def get_contents(session: DbSession, _user: CurrentUser) -> dict:
    """``{cards, sold_in_app}``. When they are equal the inventory sheet can be imported as new: every card there is
    was sold in the app, or there is none."""
    sold = select(func.count(Card.id)).where(Card.id.in_(sold_in_app()))
    return {"cards": session.scalar(select(func.count(Card.id))), "sold_in_app": session.scalar(sold)}


class CardChanges(BaseModel):
    """Only the fields being changed are sent. Text fields cannot be null; a cleared date or price is null."""

    model_config = ConfigDict(str_strip_whitespace=True)

    description: str = Field(default="", min_length=1, max_length=255)
    sport: str = Field(default="", max_length=40)
    lot: str = Field(default="", max_length=120)
    purchase_date: date | None = None
    listed_price_cents: int | None = Field(default=None, ge=0)
    listed_date: date | None = None
    assigned_to: str = Field(default="", max_length=40)
    location: str = Field(default="", max_length=60)


class CardEdit(CardChanges):
    """``sport_for_player``: a player's name. Every other card with that name in its title gets the new sport too."""

    sport_for_player: str | None = Field(default=None, min_length=SHORTEST_PLAYER_NAME, max_length=120)


@router.get("/cards/{card_id}")
def get_card(card_id: int, session: DbSession, _user: CurrentUser) -> CardOut:
    """One card, for the card details screen."""
    return CardOut.of(_card(session, card_id))


@router.put("/cards/{card_id}")
def update_card(card_id: int, body: CardEdit, session: DbSession, user: CurrentUser) -> CardOut:
    """Save the card details screen, and a new sport on the player's other cards when ``sport_for_player`` is sent.
    Each change is written to the audit log with its old and new value."""
    require_writer(user, "edit cards")
    card = _card(session, card_id)
    new_values = body.model_dump(exclude_unset=True, exclude={"sport_for_player"})
    _apply(session, user, card, new_values)
    if body.sport_for_player and new_values.get("sport"):
        same_player = select(Card).where(contains_text(body.sport_for_player, Card.description), Card.id != card.id)
        for other in session.scalars(same_player):
            _apply(session, user, other, {"sport": new_values["sport"]})
    use_one_spelling(session, user)
    session.commit()
    return CardOut.of(card)


def _apply(session: Session, user: User, card: Card, new_values: dict[str, object]) -> None:
    """Set the fields that really change, with one audit log entry for the card."""
    changes = []
    for field, value in new_values.items():
        old = getattr(card, field)
        if value != old:
            setattr(card, field, value)
            changes.append(f"{field}: {_shown(old)} -> {_shown(value)}")
    if changes:
        audit.log(session, user, "card.edit", "card", card.id, f"{card.serial}; " + "; ".join(changes))


def _card(session: Session, card_id: int) -> Card:
    card = session.get(Card, card_id)
    if card is None:
        raise NotFound(f"No card {card_id}.")
    return card


def _shown(value: object) -> str:
    return "(blank)" if value in (None, "") else str(value)


@router.get("/cards/by-serial/{serial}")
def card_by_serial(serial: str, session: DbSession, _user: CurrentUser) -> CardOut:
    """Exact lookup, e.g. CL-000412. Case is ignored."""
    card = session.scalars(select(Card).where(Card.serial == serial.strip().upper())).first()
    if card is None:
        raise NotFound(f"No card with serial {serial}.")
    return CardOut.of(card)
