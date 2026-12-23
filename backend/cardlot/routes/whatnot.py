"""Whatnot shows: /api/whatnot/shows (flowchart B3 A). See services/whatnot.py for what each result does."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.orm import object_session

from ..deps import CurrentUser, DbSession
from ..models import ShowResult, ShowStatus, WhatnotShow
from ..services import whatnot, whatnot_pile_sales, whatnot_plan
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


class MarkIn(BaseModel):
    """What happened to a card during the stream; ``mark`` null takes it back. With ``with_card_id`` the two cards
    were sold together, and ``sold_cents`` is the price of both."""

    mark: ShowResult | None
    sold_cents: int | None = None
    with_card_id: int | None = None


class OrderIn(BaseModel):
    card_ids: list[int]


class GiveawayIn(BaseModel):
    change: Literal[1, -1]


class PileSaleIn(BaseModel):
    """Low-value cards sold by count, for one amount."""

    cards: int
    sold_cents: int
    # The lot all of them came from. Empty when they are mixed.
    lot: str = Field(default="", max_length=120)


class ShowCardOut(BaseModel):
    card: CardOut
    listed_cents: int
    result: str | None
    sold_cents: int | None
    bundle: int | None
    # Notes from the stream, until the results are saved. In a 2-for-1 each card has its share of the price.
    mark: str | None
    mark_cents: int | None
    mark_bundle: int | None
    marked_at: datetime | None
    # Whether a sold card's sale came in with the Whatnot payout. Only filled in when one show is opened.
    in_books: bool | None = None
    # How many low-value cards this stands for, when they were sold by count on the stream.
    pile_cards: int | None = None


class ShowOut(BaseModel):
    id: int
    name: str
    show_date: date
    status: str
    giveaway_cards: int
    giveaways_given: int
    cards: list[ShowCardOut]

    @classmethod
    def of(cls, show: WhatnotShow) -> ShowOut:
        pile_cards = whatnot_pile_sales.cards_sold(object_session(show), show)
        return cls(
            id=show.id,
            name=show.name,
            show_date=show.show_date,
            status=show.status.value,
            giveaway_cards=show.giveaway_cards,
            giveaways_given=show.giveaways_given,
            cards=[
                ShowCardOut(
                    card=CardOut.of(row.card),
                    listed_cents=row.listed_cents,
                    result=row.result.value if row.result else None,
                    sold_cents=row.sold_cents,
                    bundle=row.bundle,
                    mark=row.mark.value if row.mark else None,
                    mark_cents=row.mark_cents,
                    mark_bundle=row.mark_bundle,
                    marked_at=row.marked_at,
                    pile_cards=pile_cards.get(row.card_id),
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
    show = whatnot.load_show(session, show_id)
    out, booked = ShowOut.of(show), whatnot.booked_card_ids(session, show)
    for row in out.cards:
        if row.result == ShowResult.SOLD:
            row.in_books = row.card.id in booked
    return out


@router.put("/shows/{show_id}/cards/{card_id}/mark")
def mark_card(show_id: int, card_id: int, body: MarkIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """Only a note, saved as the stream goes on. No card changes and nothing is booked."""
    show = whatnot.load_show(session, show_id)
    whatnot.mark_card(session, user, show, card_id, body.mark, body.sold_cents, body.with_card_id)
    session.commit()
    return ShowOut.of(show)


@router.put("/shows/{show_id}/order")
def reorder(show_id: int, body: OrderIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = whatnot.load_show(session, show_id)
    whatnot.reorder(session, user, show, body.card_ids)
    session.commit()
    return ShowOut.of(show)


@router.post("/shows/{show_id}/giveaways")
def count_giveaway(show_id: int, body: GiveawayIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = whatnot.load_show(session, show_id)
    whatnot.count_giveaway(session, user, show, body.change)
    session.commit()
    return ShowOut.of(show)


@router.post("/shows/{show_id}/pile-sales", status_code=201)
def sell_from_pile(show_id: int, body: PileSaleIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """The cards leave the pile at once, as one binder in the show, marked sold."""
    show = whatnot.load_show(session, show_id)
    whatnot_pile_sales.sell(session, user, show, cards=body.cards, sold_cents=body.sold_cents, lot=body.lot)
    session.commit()
    return ShowOut.of(show)


@router.delete("/shows/{show_id}/pile-sales/{card_id}")
def take_back_pile_sale(show_id: int, card_id: int, session: DbSession, user: CurrentUser) -> ShowOut:
    """Until the results are saved: the cards go back in the pile."""
    show = whatnot.load_show(session, show_id)
    whatnot_pile_sales.take_back(session, user, show, card_id)
    session.commit()
    return ShowOut.of(show)


@router.post("/shows/{show_id}/results")
def save_results(show_id: int, body: ResultsIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """One result per card. Sold cards wait for the Whatnot payout. Only the giveaways' cost is booked here."""
    results = [whatnot.CardResult(r.card_id, r.result, r.sold_cents, r.bundle) for r in body.results]
    show = whatnot.load_show(session, show_id)
    whatnot.record_results(session, user, show, results, body.giveaway_cards, body.post_now)
    session.commit()
    return ShowOut.of(show)


# The show still being planned (#262)


class PlannedCardIn(BaseModel):
    card_id: int
    listed: str = Field(default="", max_length=20)  # the price as typed


class PlanIn(BaseModel):
    """``version``: the plan's version the screen last loaded, or null when there was none."""

    name: str = Field(default="", max_length=120)
    show_date: str = Field(default="", max_length=10)
    giveaway_cards: int = Field(default=0, ge=0)
    cards: list[PlannedCardIn] = Field(default=[], max_length=whatnot_plan.MAX_CARDS)
    version: int | None = None


@router.get("/plan")
def get_plan(session: DbSession, _user: CurrentUser) -> dict | None:
    """The Whatnot show being planned, shared by all partners, or null. Each card says if it's ``gone`` (sold, at
    the grader...) since it was picked."""
    plan = whatnot_plan.current_plan(session)
    return asdict(plan) if plan else None


@router.put("/plan")
def save_plan(body: PlanIn, session: DbSession, user: CurrentUser) -> dict:
    """Saves the whole plan. 409 when someone else saved since ``version``: nothing is saved then."""
    new = whatnot_plan.NewPlan(
        body.name, body.show_date, body.giveaway_cards, [(card.card_id, card.listed) for card in body.cards]
    )
    plan = whatnot_plan.save_plan(session, user, new, body.version)
    session.commit()
    return asdict(plan)


@router.delete("/plan")
def drop_plan(version: int, session: DbSession, user: CurrentUser) -> dict:
    """Once the show is saved, or to throw the plan away: ``{"dropped": true}``."""
    whatnot_plan.drop_plan(session, user, version)
    session.commit()
    return {"dropped": True}
