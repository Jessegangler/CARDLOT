"""Event endpoints: /api/bookkeeping/events/<type>. Each records one money event and books its entry.

The response is the entry (as in /entries/:id) plus any cards created and any warnings for Jesse.
Set ``post_now`` to post at once (Jesse only); otherwise the entry waits as a Draft.
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import Card, JournalEntry
from ..services import accounts as acct
from ..services import problems, purchases, sales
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


class SaleOut(BaseModel):
    sale_id: int
    tax_cents: int
    entry: EntryOut
    sale_item_ids: list[int]


class SoldCardIn(BaseModel):
    card_id: int
    price_cents: int


class DirectSaleIn(EventIn):
    cards: list[SoldCardIn]
    payment_method: acct.PaymentMethod
    buyer_state: str
    shipping_cents: int = 0
    buyer_id: int | None = None


class ShowSaleIn(BaseModel):
    card_id: int
    price_cents: int
    payment_method: acct.PaymentMethod
    buyer_state: str = sales.MICHIGAN


class ShowSalesIn(EventIn):
    sales: list[ShowSaleIn]
    expected_cash_cents: int
    counted_cash_cents: int


class CancelIn(BaseModel):
    entry_date: date
    post_now: bool = False


class ItemRefundIn(BaseModel):
    sale_item_id: int
    amount_cents: int


class RefundIn(CancelIn):
    refunds: list[ItemRefundIn]
    shipping_refund_cents: int = 0
    card_coming_back: bool = True
    fee_returned_cents: int = 0
    dispute_fee_cents: int = 0


class ReturnReceivedIn(CancelIn):
    condition_ok: bool


class WriteOffIn(CancelIn):
    card_id: int
    reason: str


@router.post("/direct-sale")
def direct_sale(body: DirectSaleIn, session: DbSession, user: CurrentUser) -> SaleOut:
    """B4 A: a paid DM sale. Michigan buyers get 6% tax on the card price."""
    sale = sales.record_direct_sale(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        cards=[sales.SoldCard(card.card_id, card.price_cents) for card in body.cards],
        payment_method=body.payment_method,
        buyer_state=body.buyer_state,
        shipping_cents=body.shipping_cents,
        buyer_id=body.buyer_id,
        post_now=body.post_now,
    )
    session.commit()
    return SaleOut(
        sale_id=sale.id,
        tax_cents=sale.tax_cents,
        entry=entry_detail(_entry(session, sale.entry_id)),
        sale_item_ids=[item.id for item in sale.items],
    )


@router.post("/show-sales")
def show_sales(body: ShowSalesIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B4 B: close a show. One summary entry; over or short cash goes to 9000."""
    entry = sales.record_show_sales(
        session,
        user,
        show_date=body.entry_date,
        reference=body.reference,
        sales=[sales.ShowSale(s.card_id, s.price_cents, s.payment_method, s.buyer_state) for s in body.sales],
        expected_cash_cents=body.expected_cash_cents,
        counted_cash_cents=body.counted_cash_cents,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


@router.post("/sales/{sale_id}/cancel")
def cancel_sale(sale_id: int, body: CancelIn, session: DbSession, user: CurrentUser) -> EventOut:
    entry = problems.cancel_sale(session, user, sale_id=sale_id, entry_date=body.entry_date, post_now=body.post_now)
    session.commit()
    return EventOut(entry=entry_detail(entry))


@router.post("/sales/{sale_id}/refund")
def refund_sale(sale_id: int, body: RefundIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B5: refund (card back or not), lost in the mail, chargeback (with dispute_fee_cents), partial refund."""
    entry = problems.refund_sale(
        session,
        user,
        sale_id=sale_id,
        entry_date=body.entry_date,
        refunds=[problems.ItemRefund(r.sale_item_id, r.amount_cents) for r in body.refunds],
        shipping_refund_cents=body.shipping_refund_cents,
        card_coming_back=body.card_coming_back,
        fee_returned_cents=body.fee_returned_cents,
        dispute_fee_cents=body.dispute_fee_cents,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


@router.post("/sale-items/{sale_item_id}/return-received")
def return_received(
    sale_item_id: int, body: ReturnReceivedIn, session: DbSession, user: CurrentUser
) -> EventOut | None:
    """Returns null when the card came back damaged (no entry: the cost stays in 5000)."""
    entry = problems.return_received(
        session,
        user,
        sale_item_id=sale_item_id,
        condition_ok=body.condition_ok,
        entry_date=body.entry_date,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry)) if entry else None


@router.post("/write-off")
def write_off(body: WriteOffIn, session: DbSession, user: CurrentUser) -> EventOut:
    entry = problems.write_off_card(
        session, user, card_id=body.card_id, reason=body.reason, entry_date=body.entry_date, post_now=body.post_now
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


def _entry(session: DbSession, entry_id: int | None) -> JournalEntry:
    return session.get(JournalEntry, entry_id)
