"""Whatnot shows: /api/whatnot/shows (flowchart B3 A). See services/whatnot.py for what each result does."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import ShowResult, ShowStatus, WhatnotShow
from ..services import whatnot
from .events import CardOut

router = APIRouter(prefix="/api/whatnot", tags=["whatnot"])


class PickedCardIn(BaseModel):
    card_id: int
    listed_cents: int


class ShowIn(BaseModel):
    name: str
    show_date: date
    cards: list[PickedCardIn]
    # Low-value cards to give away during the show, by count.
    giveaway_cards: int = 0


class ResultIn(BaseModel):
    card_id: int
    result: ShowResult
    sold_cents: int | None = None
    bundle: int | None = None


class ResultsIn(BaseModel):
    results: list[ResultIn]
    # How many low-value cards were given away. Required when the show planned some.
    giveaway_cards: int | None = None
    post_now: bool = False


class ShowCardOut(BaseModel):
    card: CardOut
    listed_cents: int
    result: str | None
    sold_cents: int | None
    bundle: int | None


class ShowOut(BaseModel):
    id: int
    name: str
    show_date: date
    status: str
    giveaway_cards: int
    cards: list[ShowCardOut]

    @classmethod
    def of(cls, show: WhatnotShow) -> ShowOut:
        return cls(
            id=show.id,
            name=show.name,
            show_date=show.show_date,
            status=show.status.value,
            giveaway_cards=show.giveaway_cards,
            cards=[
                ShowCardOut(
                    card=CardOut.of(row.card),
                    listed_cents=row.listed_cents,
                    result=row.result.value if row.result else None,
                    sold_cents=row.sold_cents,
                    bundle=row.bundle,
                )
                for row in show.cards
            ],
        )


@router.post("/shows", status_code=201)
def create_show(body: ShowIn, session: DbSession, user: CurrentUser) -> ShowOut:
    picked = [whatnot.PickedCard(card.card_id, card.listed_cents) for card in body.cards]
    show = whatnot.create_show(session, user, body.name, body.show_date, picked, body.giveaway_cards)
    session.commit()
    return ShowOut.of(show)


@router.get("/shows")
def list_shows(session: DbSession, _user: CurrentUser, status: ShowStatus | None = None) -> list[ShowOut]:
    return [ShowOut.of(show) for show in whatnot.shows(session, status)]


@router.get("/shows/{show_id}")
def get_show(show_id: int, session: DbSession, _user: CurrentUser) -> ShowOut:
    return ShowOut.of(whatnot.load_show(session, show_id))


@router.post("/shows/{show_id}/results")
def save_results(show_id: int, body: ResultsIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """One result per card. Sold cards wait for the Whatnot payout. Only the giveaways' cost is booked here."""
    results = [whatnot.CardResult(r.card_id, r.result, r.sold_cents, r.bundle) for r in body.results]
    show = whatnot.load_show(session, show_id)
    whatnot.record_results(session, user, show, results, body.giveaway_cards, body.post_now)
    session.commit()
    return ShowOut.of(show)
