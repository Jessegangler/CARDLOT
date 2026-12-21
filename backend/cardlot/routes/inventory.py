"""Card lookup for the screens: /api/inventory/cards (issue 16, PR 47).

Read-only: cards are created and changed by bookkeeping events (purchase, sale, grading, Whatnot results).
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import func, select

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Card, CardStatus
from .events import CardOut
from .search import contains_text

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

MAX_CARDS_PER_PAGE = 500
TOTAL_COUNT_HEADER = "X-Total-Count"


@router.get("/cards")
def list_cards(
    response: Response,
    session: DbSession,
    _user: CurrentUser,
    status: Annotated[list[CardStatus] | None, Query()] = None,
    search: str = "",
    limit: Annotated[int, Query(ge=1, le=MAX_CARDS_PER_PAGE)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[CardOut]:
    """Cards by serial order. ``status`` can repeat (``?status=hold&status=listed`` = cards in stock);
    ``search`` matches the serial or the description, ignoring case. The ``X-Total-Count`` header holds how many
    cards match in all, for "showing 100 of 562"."""
    matching = select(Card)
    if status:
        matching = matching.where(Card.status.in_(status))
    if search.strip():
        matching = matching.where(contains_text(search.strip(), Card.serial, Card.description))
    response.headers[TOTAL_COUNT_HEADER] = str(session.scalar(select(func.count()).select_from(matching.subquery())))
    page = matching.order_by(Card.serial).limit(limit).offset(offset)
    return [CardOut.of(card) for card in session.scalars(page)]


@router.get("/cards/{card_id}")
def get_card(card_id: int, session: DbSession, _user: CurrentUser) -> CardOut:
    """One card, for the card details screen."""
    card = session.get(Card, card_id)
    if card is None:
        raise NotFound(f"No card {card_id}.")
    return CardOut.of(card)


@router.get("/cards/by-serial/{serial}")
def card_by_serial(serial: str, session: DbSession, _user: CurrentUser) -> CardOut:
    """Exact lookup, e.g. CL-000412. Case is ignored."""
    card = session.scalars(select(Card).where(Card.serial == serial.strip().upper())).first()
    if card is None:
        raise NotFound(f"No card with serial {serial}.")
    return CardOut.of(card)
