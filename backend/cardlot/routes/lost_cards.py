"""Cards lost in the mail: /api/inventory/lost-cards. See services/lost_cards.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import LostCardClaim
from ..services import ebay_health, lost_cards, not_received

router = APIRouter(prefix="/api/inventory/lost-cards", tags=["inventory"])


@router.get("")
def get_lost_cards(session: DbSession, _user: CurrentUser) -> list[dict]:
    return [asdict(row) for row in lost_cards.lost_cards(session)]


class NotReceivedOut(BaseModel):
    """``problem``: why eBay can't be asked for these, or empty."""

    requests: list[not_received.Shown]
    problem: str


@router.get("/not-received")
def get_not_received(session: DbSession, _user: CurrentUser) -> NotReceivedOut:
    """Orders whose eBay buyers say they never arrived, until that has ended (#318)."""
    return NotReceivedOut(requests=not_received.shown(session), problem=ebay_health.not_received_problem(session))


@router.post("/not-received/{inquiry_id}/done")
def post_not_received_done(inquiry_id: str, session: DbSession, user: CurrentUser) -> dict:
    """A person looked at a refunded order that CARDLOT couldn't place."""
    not_received.done(session, user, inquiry_id)
    session.commit()
    return {"saved": True}


class LostInMail(BaseModel):
    serial: str
    shipped_on: date
    owner: str = Field(default="", max_length=40)


@router.post("")
def post_lost_card(body: LostInMail, session: DbSession, user: CurrentUser) -> dict:
    """A sold card got lost on its way to the buyer: ``{serial}``."""
    card = lost_cards.mark_lost(session, user, body.serial, body.shipped_on, body.owner)
    session.commit()
    return {"serial": card.serial}


class ClaimChange(BaseModel):
    claim: LostCardClaim | None = None
    shipped_on: date | None = None
    owner: str | None = Field(default=None, max_length=40)


@router.patch("/{card_id}")
def patch_claim(card_id: int, body: ClaimChange, session: DbSession, user: CurrentUser) -> dict:
    lost_cards.update_claim(session, user, card_id, claim=body.claim, shipped_on=body.shipped_on, owner=body.owner)
    session.commit()
    return {"saved": True}


@router.post("/{card_id}/came-back")
def post_came_back(card_id: int, session: DbSession, user: CurrentUser) -> dict:
    """``{status}`` is still "lost" when the books count the card as gone."""
    card = lost_cards.came_back(session, user, card_id)
    session.commit()
    return {"status": card.status}
