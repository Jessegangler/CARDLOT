"""Consignment both ways: /api/consignments (#294). See services/consignments.py.

``direction`` "in" is someone else's cards that we sell, "out" is our cards that someone else sells.
"""

from __future__ import annotations

from dataclasses import asdict
from datetime import date
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..models import Card, CardStatus, Consignment, ConsignmentCard, ConsignmentDirection, LowValuePile, SaleItem
from ..services import accounts as acct
from ..services import consignments
from .bookkeeping import EntryOut, entry_detail
from .card_facts import CardFacts

router = APIRouter(prefix="/api/consignments", tags=["consignments"])


class SoldOut(BaseModel):
    """``owner_cents`` is the part of whoever owns the card: them when it is in, us when it is out."""

    sale_item_id: int
    sold_date: date
    price_cents: int
    refunded_cents: int
    fee_cents: int
    owner_cents: int

    @classmethod
    def of(cls, item: SaleItem, direction: ConsignmentDirection) -> SoldOut:
        kept_price = item.price_cents - item.refunded_cents
        owner = item.owner_cents if direction == ConsignmentDirection.IN else item.net_after_fees_cents or 0
        return cls(
            sale_item_id=item.id,
            sold_date=item.sale.sale_date,
            price_cents=item.price_cents,
            refunded_cents=item.refunded_cents,
            fee_cents=max(kept_price - owner, 0),
            owner_cents=owner,
        )


class ConsignedCardOut(BaseModel):
    """``state``: "open" is still to be sold; "waiting" is sold on Whatnot, and its payout isn't booked yet."""

    card_id: int
    serial: str
    description: str
    state: Literal["open", "sold", "waiting", "back", "lost"]
    listed_price_cents: int | None
    lowest_price_cents: int | None
    ended_date: date | None
    lost_owed_cents: int
    sold: list[SoldOut]

    @classmethod
    def of(cls, row: ConsignmentCard, items: list[SaleItem]) -> ConsignedCardOut:
        card = row.card
        return cls(
            card_id=card.id,
            serial=card.serial,
            description=card.description,
            state=_state(row, items),
            listed_price_cents=card.listed_price_cents,
            lowest_price_cents=card.lowest_price_cents,
            ended_date=row.ended_date,
            lost_owed_cents=row.lost_owed_cents,
            sold=[SoldOut.of(item, row.consignment.direction) for item in items],
        )


class TheirPileOut(BaseModel):
    """Their cards kept by count. ``price_cents`` is what they sold for after refunds, ``owner_cents`` the owner's part
    of it. ``lost_owed_cents`` is what we owe for the ones we lost."""

    id: int
    name: str
    asking_price_cents: int | None
    left: int
    sold: int
    price_cents: int
    owner_cents: int
    given_back: int
    lost: int
    lost_owed_cents: int

    @classmethod
    def of(cls, session: Session, pile: LowValuePile) -> TheirPileOut:
        so_far = asdict(consignments.pile_so_far(session, pile))
        return cls(id=pile.id, name=pile.name, asking_price_cents=pile.asking_price_cents, **so_far)


def _state(row: ConsignmentCard, items: list[SaleItem]) -> Literal["open", "sold", "waiting", "back", "lost"]:
    if consignments.is_open(row):
        return "open"
    if row.ended_date is not None:
        return "lost" if row.lost_entry_id else "back"
    if items:
        return "sold"
    return "waiting" if row.card.status == CardStatus.SOLD else "lost"


class ConsignmentOut(BaseModel):
    id: int
    direction: ConsignmentDirection
    contact_id: int
    name: str
    reach: str
    start_date: date
    due_date: date | None
    fee_basis_points: int | None
    fee_per_card_cents: int | None
    notes: str
    cards: list[ConsignedCardOut]
    piles: list[TheirPileOut]

    @classmethod
    def of(cls, session: Session, deal: Consignment, items: dict[tuple[int, int], list[SaleItem]]) -> ConsignmentOut:
        return cls(
            id=deal.id,
            direction=deal.direction,
            contact_id=deal.contact_id,
            name=deal.contact.name,
            reach=deal.contact.reach,
            start_date=deal.start_date,
            due_date=deal.due_date,
            fee_basis_points=deal.fee_basis_points,
            fee_per_card_cents=deal.fee_per_card_cents,
            notes=deal.notes,
            cards=[ConsignedCardOut.of(row, items.get((deal.id, row.card_id), [])) for row in deal.cards],
            piles=[TheirPileOut.of(session, pile) for pile in deal.piles],
        )


class PaymentOut(BaseModel):
    id: int
    contact_id: int
    direction: ConsignmentDirection
    paid_date: date
    amount_cents: int
    payment_method: str


class BalanceOut(BaseModel):
    """What we still owe an owner (in), or what a seller still owes us (out). Below zero: too much was paid."""

    contact_id: int
    direction: ConsignmentDirection
    open_cents: int


class ConsignmentsOut(BaseModel):
    consignments: list[ConsignmentOut]
    balances: list[BalanceOut]
    payments: list[PaymentOut]


class TermsIn(BaseModel):
    reach: str = Field(default="", max_length=160)
    due_date: date | None = None
    fee_basis_points: int | None = None
    fee_per_card_cents: int | None = None
    notes: str = Field(default="", max_length=500)

    def terms(self) -> consignments.Terms:
        return consignments.Terms(self.due_date, self.fee_basis_points, self.fee_per_card_cents, self.notes)


class DealIn(TermsIn):
    name: str = Field(min_length=1, max_length=160)
    start_date: date


class ConsignedCardIn(CardFacts):
    description: str = Field(min_length=1, max_length=255)
    sport: str = Field(default="", max_length=40)
    lowest_price_cents: int | None = Field(default=None, ge=0)


class NewPileIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    cards: int = Field(gt=0)
    asking_price_cents: int | None = Field(default=None, gt=0)


class TakeInIn(DealIn):
    """At least one card or one pile."""

    cards: list[ConsignedCardIn] = []
    piles: list[NewPileIn] = []


class HandedOverIn(BaseModel):
    card_id: int
    lowest_price_cents: int | None = Field(default=None, ge=0)


class HandOverIn(DealIn):
    cards: list[HandedOverIn] = Field(min_length=1)


class ChangedOut(BaseModel):
    """``maybe_on_ebay``: serials of cards that were Listed, so a person has to end their eBay listing."""

    consignment: ConsignmentOut
    maybe_on_ebay: list[str] = []


class GiveBackIn(BaseModel):
    card_ids: list[int] = Field(min_length=1)
    back_date: date


class LostIn(BaseModel):
    card_id: int
    entry_date: date
    owed_cents: int = Field(ge=0)
    post_now: bool = False


class SoldBySellerIn(BaseModel):
    """``fee_cents`` left out: the fee of the deal."""

    card_id: int
    sale_date: date
    price_cents: int = Field(gt=0)
    fee_cents: int | None = Field(default=None, ge=0)
    post_now: bool = False


class PayIn(BaseModel):
    contact_id: int
    direction: ConsignmentDirection
    amount_cents: int = Field(gt=0)
    payment_method: acct.PaymentMethod
    paid_date: date
    is_back: bool = False
    post_now: bool = False


@router.get("")
def list_consignments(session: DbSession, _user: CurrentUser) -> ConsignmentsOut:
    items = consignments.sale_items(session)
    return ConsignmentsOut(
        consignments=[ConsignmentOut.of(session, deal, items) for deal in consignments.all_consignments(session)],
        balances=[
            BalanceOut(contact_id=contact_id, direction=direction, open_cents=cents)
            for direction in ConsignmentDirection
            for contact_id, cents in consignments.balances(session, direction).items()
        ],
        payments=[
            PaymentOut(**{name: getattr(payment, name) for name in PaymentOut.model_fields})
            for direction in ConsignmentDirection
            for payment in consignments.payments(session, direction)
        ],
    )


@router.post("/in", status_code=201)
def take_in(body: TakeInIn, session: DbSession, user: CurrentUser) -> ChangedOut:
    """Someone's cards come in to be sold for them."""
    own_fields = {"description", "lowest_price_cents"}
    deal = consignments.take_in(
        session,
        user,
        owner=body.name,
        reach=body.reach,
        start_date=body.start_date,
        terms=body.terms(),
        cards=[
            consignments.NewConsignedCard(
                card.description, card.lowest_price_cents, card.model_dump(exclude=own_fields)
            )
            for card in body.cards
        ],
        piles=[consignments.NewPile(**pile.model_dump()) for pile in body.piles],
    )
    return _saved(session, deal)


@router.post("/out", status_code=201)
def hand_over(body: HandOverIn, session: DbSession, user: CurrentUser) -> ChangedOut:
    """Our cards go to someone who sells them for us."""
    deal, listed = consignments.hand_over(
        session,
        user,
        seller=body.name,
        reach=body.reach,
        start_date=body.start_date,
        terms=body.terms(),
        cards=[consignments.CardHandedOver(card.card_id, card.lowest_price_cents) for card in body.cards],
    )
    return _saved(session, deal, listed)


@router.post("/payments", status_code=201)
def pay(body: PayIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """In: we paid an owner. Out: a seller paid us. ``is_back``: the other way around, for what was paid too much."""
    payment = consignments.pay(session, user, **body.model_dump())
    session.commit()
    return entry_detail(payment.entry)


@router.put("/{consignment_id}")
def change(consignment_id: int, body: TermsIn, session: DbSession, user: CurrentUser) -> ChangedOut:
    deal = consignments.load(session, consignment_id)
    consignments.change(session, user, deal, reach=body.reach, terms=body.terms())
    return _saved(session, deal)


@router.post("/{consignment_id}/back")
def give_back(consignment_id: int, body: GiveBackIn, session: DbSession, user: CurrentUser) -> ChangedOut:
    """Unsold cards went back to whoever owns them."""
    deal = consignments.load(session, consignment_id)
    listed = consignments.give_back(session, user, deal, body.card_ids, body.back_date)
    return _saved(session, deal, listed)


@router.post("/{consignment_id}/lost")
def lost(consignment_id: int, body: LostIn, session: DbSession, user: CurrentUser) -> ChangedOut:
    """We lost or damaged someone else's card, and owe them ``owed_cents`` for it."""
    deal = consignments.load(session, consignment_id)
    consignments.lost(session, user, deal, **body.model_dump())
    return _saved(session, deal)


@router.post("/{consignment_id}/sold")
def sold(consignment_id: int, body: SoldBySellerIn, session: DbSession, user: CurrentUser) -> ChangedOut:
    """A seller sold a card of ours."""
    deal = consignments.load(session, consignment_id)
    consignments.sold_by_seller(
        session,
        user,
        deal,
        card_id=body.card_id,
        sale_date=body.sale_date,
        price_cents=body.price_cents,
        fee=body.fee_cents,
        post_now=body.post_now,
    )
    return _saved(session, deal)


def _saved(session: DbSession, deal: Consignment, listed: list[Card] | None = None) -> ChangedOut:
    serials = [card.serial for card in listed or []]
    session.commit()
    return ChangedOut(
        consignment=ConsignmentOut.of(session, deal, consignments.sale_items(session)), maybe_on_ebay=serials
    )
