"""Event endpoints: /api/bookkeeping/events/<type>. Each records one money event and books its entry.

The response is the entry (as in /entries/:id) plus any cards created and any warnings for Jesse.
Set ``post_now`` to post at once (Jesse only); otherwise the entry waits as a Draft.
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import Card
from ..services import accounts as acct
from ..services import purchases
from .bookkeeping import EntryOut, entry_detail

router = APIRouter(prefix="/api/bookkeeping/events", tags=["bookkeeping events"])


class PaymentIn(BaseModel):
    method: acct.PaymentMethod
    partner: acct.Partner | None = None
    personal_choice: acct.PersonalPaymentChoice | None = None

    def to_service(self) -> purchases.Payment:
        return purchases.Payment(self.method, self.partner, self.personal_choice)


class NewCardIn(BaseModel):
    description: str
    price_cents: int
    group_count: int = 1

    def to_service(self) -> purchases.NewCard:
        return purchases.NewCard(self.description, self.price_cents, self.group_count)


class CardOut(BaseModel):
    id: int
    serial: str
    description: str
    status: str
    cost_cents: int
    group_count: int

    @classmethod
    def of(cls, card: Card) -> CardOut:
        return cls(
            id=card.id,
            serial=card.serial,
            description=card.description,
            status=card.status.value,
            cost_cents=card.cost_cents,
            group_count=card.group_count,
        )


class EventOut(BaseModel):
    entry: EntryOut
    cards: list[CardOut] = []
    warnings: list[str] = []


class EventIn(BaseModel):
    entry_date: date
    reference: str
    post_now: bool = False


class PurchaseIn(EventIn):
    cards: list[NewCardIn]
    cards_total_cents: int
    payment: PaymentIn
    shipping_cents: int = 0
    sales_tax_cents: int = 0
    vendor_id: int | None = None


class TradedCardIn(BaseModel):
    card_id: int
    credit_cents: int


class TradeIn(EventIn):
    cards_out: list[TradedCardIn]
    cards_in: list[NewCardIn]
    cash_paid_cents: int = 0
    store_id: int | None = None


class GradingIn(EventIn):
    card_ids: list[int]
    fee_per_card_cents: int
    shipping_and_insurance_cents: int = 0
    payment: PaymentIn


@router.post("/purchase")
def purchase(body: PurchaseIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B1 A and B: a normal purchase or a bulk lot (cards with group_count > 1)."""
    result = purchases.record_purchase(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        cards=[card.to_service() for card in body.cards],
        cards_total_cents=body.cards_total_cents,
        payment=body.payment.to_service(),
        shipping_cents=body.shipping_cents,
        sales_tax_cents=body.sales_tax_cents,
        vendor_id=body.vendor_id,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(
        entry=entry_detail(result.entry), cards=[CardOut.of(c) for c in result.cards], warnings=result.warnings
    )


@router.post("/trade")
def trade(body: TradeIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B1 D: trade-in at a store for credit."""
    result = purchases.record_trade(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        cards_out=[purchases.TradedCard(card.card_id, card.credit_cents) for card in body.cards_out],
        cards_in=[card.to_service() for card in body.cards_in],
        cash_paid_cents=body.cash_paid_cents,
        store_id=body.store_id,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(result.entry), cards=[CardOut.of(c) for c in result.cards])


@router.post("/grading")
def grading(body: GradingIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B1 E: send cards to PSA, Beckett or SGC."""
    entry = purchases.send_to_grader(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        card_ids=body.card_ids,
        fee_per_card_cents=body.fee_per_card_cents,
        shipping_and_insurance_cents=body.shipping_and_insurance_cents,
        payment=body.payment.to_service(),
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


@router.post("/grading/{card_id}/received")
def grading_received(card_id: int, session: DbSession, user: CurrentUser) -> CardOut:
    card = purchases.receive_from_grader(session, user, card_id)
    session.commit()
    return CardOut.of(card)
