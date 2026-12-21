"""Card lookup for the screens: /api/inventory/cards (issue 16).

Read-only for now. The inventory module adds create and edit routes when its screens are wired.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Card, CardStatus
from .events import CardOut

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

MAX_CARDS_PER_PAGE = 500


@router.get("/cards")
def list_cards(
    session: DbSession,
    _user: CurrentUser,
    status: Annotated[list[CardStatus] | None, Query()] = None,
    search: str = "",
    limit: Annotated[int, Query(ge=1, le=MAX_CARDS_PER_PAGE)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[CardOut]:
    """Cards by serial order. ``status`` can repeat (``?status=hold&status=listed`` = cards in stock);
    ``search`` matches the serial or the description, ignoring case."""
    query = select(Card).order_by(Card.serial).limit(limit).offset(offset)
    if status:
        query = query.where(Card.status.in_(status))
    if search.strip():
        pattern = f"%{search.strip()}%"
        query = query.where(Card.serial.ilike(pattern) | Card.description.ilike(pattern))
    return [CardOut.of(card) for card in session.scalars(query)]


@router.get("/cards/by-serial/{serial}")
def card_by_serial(serial: str, session: DbSession, _user: CurrentUser) -> CardOut:
    """Exact lookup, e.g. CL-000412. Case is ignored."""
    card = session.scalars(select(Card).where(Card.serial == serial.strip().upper())).first()
    if card is None:
        raise NotFound(f"No card with serial {serial}.")
    return CardOut.of(card)
