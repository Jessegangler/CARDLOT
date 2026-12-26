"""Sales on record, to refund one or say what became of its cards. See services/sale_lookup.py.

The refund, return and write-off themselves are events (routes/events.py).
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import Sale
from ..services import accounts as acct
from ..services import problems, sale_lookup

router = APIRouter(prefix="/api/bookkeeping/sale-records", tags=["sale records"])

MOST_SALES = 50


class SaleItemRecordOut(BaseModel):
    """``waiting``: the buyer has the whole price back, and nobody has said yet whether the card came back."""

    id: int
    card_id: int
    serial: str
    description: str
    price_cents: int
    refunded_cents: int
    cost_cents: int
    outcome: str
    waiting: bool


class PileItemRecordOut(BaseModel):
    """Low-value cards sold by count. ``returned`` of them are back in the pile."""

    id: int
    description: str
    count: int
    price_cents: int
    refunded_cents: int
    cost_cents: int
    returned: int


class SaleRecordOut(BaseModel):
    """``can_refund`` is false for eBay and Whatnot: those refunds come in with the payout.
    ``has_fees``: the way it was paid charges fees, so a refund can return one or add a dispute fee."""

    id: int
    channel: str
    sale_date: date
    reference: str
    order_number: str
    payment_method: str
    shipping_cents: int
    shipping_refunded_cents: int
    tax_cents: int
    shipping_taxed: bool
    can_refund: bool
    has_fees: bool
    items: list[SaleItemRecordOut]
    pile_items: list[PileItemRecordOut]

    @classmethod
    def of(cls, sale: Sale, reference: str, waiting: set[int]) -> SaleRecordOut:
        can_refund = sale.channel in problems.OWN_SALE_CHANNELS
        return cls(
            id=sale.id,
            channel=sale.channel.value,
            sale_date=sale.sale_date,
            reference=reference,
            order_number=sale.order_number,
            payment_method=sale.payment_method,
            shipping_cents=sale.shipping_cents,
            shipping_refunded_cents=sale.shipping_refunded_cents,
            tax_cents=sale.tax_cents,
            shipping_taxed=bool(sale.shipping_taxed),
            can_refund=can_refund,
            has_fees=can_refund and acct.PaymentMethod(sale.payment_method) in acct.FEE_ACCOUNT_BY_PAYMENT_METHOD,
            items=[
                SaleItemRecordOut(
                    id=item.id,
                    card_id=item.card_id,
                    serial=item.card.serial,
                    description=item.card.description,
                    price_cents=item.price_cents,
                    refunded_cents=item.refunded_cents,
                    cost_cents=item.cost_cents,
                    outcome=item.outcome.value,
                    waiting=item.id in waiting,
                )
                for item in sale.items
            ],
            pile_items=[
                PileItemRecordOut(
                    id=item.id,
                    description=item.description,
                    count=item.count,
                    price_cents=item.price_cents,
                    refunded_cents=item.refunded_cents,
                    cost_cents=item.cost_cents,
                    returned=item.returned,
                )
                for item in sale.pile_items
            ],
        )


@router.get("")
def list_sales(
    session: DbSession,
    _user: CurrentUser,
    search: str = Query(default="", max_length=200),
    waiting: bool = False,
) -> list[SaleRecordOut]:
    """The newest sales that match ``search``, or with ``waiting`` every sale with a refunded card not yet back."""
    sales = (
        sale_lookup.sales_waiting_for_card(session)
        if waiting
        else sale_lookup.find_sales(session, search, limit=MOST_SALES)
    )
    references = sale_lookup.references(session, sales)
    waiting_ids = sale_lookup.waiting_item_ids(session)
    return [SaleRecordOut.of(sale, references.get(sale.id, ""), waiting_ids) for sale in sales]
