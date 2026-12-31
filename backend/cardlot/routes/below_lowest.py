"""Asking for a yes to sell a card below its lowest price (#583): /api/sales/below-lowest. A yes sells nothing: the one
who asked saves the sale again. See services/below_lowest.py."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import BelowLowestRequest
from ..services import below_lowest

router = APIRouter(prefix="/api/sales/below-lowest", tags=["sales"])


class AskIn(BaseModel):
    card_id: int
    price_cents: int = Field(ge=0)


class RequestOut(BaseModel):
    id: int
    serial: str
    description: str
    price_cents: int
    lowest_price_cents: int
    asked_by: str
    asked_at: datetime

    @classmethod
    def of(cls, request: BelowLowestRequest) -> RequestOut:
        return cls(
            id=request.id,
            serial=request.card.serial,
            description=request.card.description,
            price_cents=request.price_cents,
            lowest_price_cents=request.lowest_price_cents,
            asked_by=request.asked_by.display_name or request.asked_by.username,
            asked_at=request.asked_at,
        )


@router.get("")
def list_waiting(session: DbSession, user: CurrentUser) -> list[RequestOut]:
    """Those this person can answer. None for someone who may not."""
    return [RequestOut.of(each) for each in below_lowest.waiting(session, user)]


@router.post("", status_code=201)
def ask(body: AskIn, session: DbSession, user: CurrentUser) -> RequestOut:
    request = below_lowest.ask(session, user, body.card_id, body.price_cents)
    session.commit()
    return RequestOut.of(request)


@router.post("/{request_id}/yes")
def say_yes(request_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    below_lowest.answer(session, user, request_id, is_yes=True)
    session.commit()
    return {"saved": True}


@router.post("/{request_id}/no")
def say_no(request_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    below_lowest.answer(session, user, request_id, is_yes=False)
    session.commit()
    return {"saved": True}
