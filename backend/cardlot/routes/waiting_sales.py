"""Sales waiting for payment (#272, part 4): /api/sales/waiting. Saving or cancelling books nothing; "paid" books the
direct sale once, posted at once for Jesse and a draft for the others, as "Paid: save the sale" does."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..permissions import Permission, may
from ..services import business, waiting_sales
from ..services.pile_sales import PileCards
from ..services.waiting_sales import SaleFields, Waiting, WithoutFee

router = APIRouter(prefix="/api/sales/waiting", tags=["sales"])


class WaitingCardIO(BaseModel):
    card_id: int
    price_cents: int


class WaitingPileIO(BaseModel):
    """Low-value cards sold by count, with one price for all of them."""

    count: int
    price_cents: int
    description: str = Field(default="", max_length=120)
    pile_id: int | None = None


class WaitingIn(BaseModel):
    buyer_name: str = Field(max_length=120)
    buyer_state: str = Field(default="", max_length=2)  # empty: the business's own state
    payment_method: str = "paypal"
    shipping_cents: int = 0
    cards: list[WaitingCardIO] = Field(max_length=200)
    from_pile: list[WaitingPileIO] = Field(default=[], max_length=20)
    version: int = 0  # the version you opened, when changing one

    def fields(self) -> SaleFields:
        return SaleFields(
            buyer_name=self.buyer_name,
            buyer_state=self.buyer_state,
            payment_method=self.payment_method,
            shipping_cents=self.shipping_cents,
            cards=[(card.card_id, card.price_cents) for card in self.cards],
            from_pile=[PileCards(**each.model_dump()) for each in self.from_pile],
        )


class WaitingOut(BaseModel):
    id: int
    buyer_name: str
    buyer_state: str
    payment_method: str
    shipping_cents: int
    cards: list[WaitingCardIO]
    from_pile: list[WaitingPileIO]
    total_cents: int
    gone: list[str]
    version: int
    created_at: datetime

    @classmethod
    def of(cls, found: Waiting) -> WaitingOut:
        sale = found.sale
        return cls(
            id=sale.id,
            buyer_name=sale.buyer_name,
            buyer_state=sale.buyer_state,
            payment_method=sale.payment_method,
            shipping_cents=sale.shipping_cents,
            cards=[WaitingCardIO(**each) for each in sale.cards],
            from_pile=[WaitingPileIO(**each) for each in sale.from_pile or []],
            total_cents=found.total_cents,
            gone=found.gone,
            version=sale.version,
            created_at=sale.created_at,
        )


class PaidIn(BaseModel):
    paid_on: date
    fee_cents: int | None = None  # what PayPal or Venmo kept; leave out when not known yet


class PaidOut(BaseModel):
    sale_id: int
    entry_id: int


@router.get("")
def list_waiting(session: DbSession, _user: CurrentUser) -> list[WaitingOut]:
    return [WaitingOut.of(found) for found in waiting_sales.waiting(session)]


@router.get("/cards")
def cards_waiting(session: DbSession, _user: CurrentUser) -> dict[int, str]:
    """Card id to the buyer it waits for, for "Waiting for payment from" on the card."""
    return waiting_sales.waiting_for(session)


@router.get("/without-fee")
def sales_without_fee(session: DbSession, _user: CurrentUser) -> list[WithoutFee]:
    """PayPal and Venmo sales whose fee can still be added (POST /api/bookkeeping/events/sales/{id}/fee)."""
    return waiting_sales.without_fee(session, business.today(session))


@router.post("", status_code=201)
def add_waiting(body: WaitingIn, session: DbSession, user: CurrentUser) -> WaitingOut:
    found = waiting_sales.save(session, user, body.fields())
    session.commit()
    return WaitingOut.of(found)


@router.put("/{sale_id}")
def change_waiting(sale_id: int, body: WaitingIn, session: DbSession, user: CurrentUser) -> WaitingOut:
    found = waiting_sales.save(session, user, body.fields(), sale_id, body.version)
    session.commit()
    return WaitingOut.of(found)


@router.post("/{sale_id}/cancel")
def cancel_waiting(sale_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    waiting_sales.cancel(session, user, sale_id)
    session.commit()
    return {"cancelled": True}


@router.post("/{sale_id}/paid")
def mark_paid(sale_id: int, body: PaidIn, session: DbSession, user: CurrentUser) -> PaidOut:
    post_now = may(user, Permission.POST)
    booked = waiting_sales.mark_paid(session, user, sale_id, body.paid_on, post_now, body.fee_cents)
    session.commit()
    return PaidOut(sale_id=booked.id, entry_id=booked.entry_id)
