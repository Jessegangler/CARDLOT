"""Sales waiting for payment (#272, part 4): a DM or in-person sale whose invoice went out, kept on the server so it's
there after a refresh and for every partner. Waiting books nothing and sells no card. "Paid" books it the same way as
"Paid: save the sale" (``sales.record_direct_sale``), with the day it was paid, once however often it's pressed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, ChangedMeanwhile, NotFound
from ..models import Card, Sale, User, WaitingSale, utcnow
from ..money import dollars
from . import accounts as acct
from . import sales
from .cards import SELLABLE_STATUSES
from .ledger import require_writer

PAYMENTS = (acct.PaymentMethod.SHOW_CASH, acct.PaymentMethod.PAYPAL, acct.PaymentMethod.VENMO, acct.PaymentMethod.ZELLE)


@dataclass
class SaleFields:
    buyer_name: str
    buyer_state: str = "MI"
    payment_method: str = "paypal"
    shipping_cents: int = 0
    cards: list[tuple[int, int]] = field(default_factory=list)  # (card id, price in cents)


@dataclass(frozen=True)
class Waiting:
    sale: WaitingSale
    total_cents: int
    # Cards in it that were sold, traded or sent off elsewhere since: it can't be marked paid with them in it.
    gone: list[str]


def _checked(session: Session, fields: SaleFields) -> SaleFields:
    fields.buyer_name = fields.buyer_name.strip()
    fields.buyer_state = fields.buyer_state.strip().upper()
    if not fields.buyer_name:
        raise BookkeepingError("Enter the buyer's name.")
    if len(fields.buyer_state) != 2 or not fields.buyer_state.isalpha():
        raise BookkeepingError("Enter the buyer's state as two letters, like MI.")
    if fields.payment_method not in PAYMENTS:
        raise BookkeepingError("The buyer pays with cash, PayPal, Venmo or Zelle.")
    if fields.shipping_cents < 0:
        raise BookkeepingError("Shipping can't be negative.")
    if not fields.cards:
        raise BookkeepingError("Add at least one card.")
    if len({card_id for card_id, _ in fields.cards}) != len(fields.cards):
        raise BookkeepingError("A card is in the sale twice.")
    for card_id, price in fields.cards:
        card = session.get(Card, card_id)
        if card is None:
            raise NotFound(f"Card {card_id} does not exist.")
        if price <= 0:
            raise BookkeepingError(f"{card.serial} needs a price.")
    return fields


def total_cents(sale: WaitingSale) -> int:
    cards = sum(each["price_cents"] for each in sale.cards)
    return cards + sale.shipping_cents + sales.michigan_sales_tax_cents(cards, sale.buyer_state)


def _gone(session: Session, sale: WaitingSale) -> list[str]:
    cards = [session.get(Card, each["card_id"]) for each in sale.cards]
    return [card.serial for card in cards if card is not None and card.status not in SELLABLE_STATUSES]


def _shown(session: Session, sale: WaitingSale) -> Waiting:
    return Waiting(sale, total_cents(sale), _gone(session, sale))


def waiting(session: Session) -> list[Waiting]:
    """Every sale still waiting for payment, oldest first."""
    query = select(WaitingSale).where(WaitingSale.cancelled_at.is_(None), WaitingSale.paid_sale_id.is_(None))
    return [_shown(session, sale) for sale in session.scalars(query.order_by(WaitingSale.id))]


def waiting_for(session: Session) -> dict[int, str]:
    """Card id to the buyer it waits for, for "Waiting for payment from" on the card."""
    return {each["card_id"]: found.sale.buyer_name for found in waiting(session) for each in found.sale.cards}


def _waiting_sale(session: Session, sale_id: int) -> WaitingSale:
    sale = session.get(WaitingSale, sale_id)
    if sale is None:
        raise NotFound(f"There is no waiting sale number {sale_id}.")
    return sale


def _said(sale: WaitingSale) -> str:
    return f"{sale.buyer_name}, {dollars(total_cents(sale))}"


def _fill(sale: WaitingSale, fields: SaleFields) -> None:
    sale.buyer_name, sale.buyer_state = fields.buyer_name, fields.buyer_state
    sale.payment_method, sale.shipping_cents = fields.payment_method, fields.shipping_cents
    sale.cards = [{"card_id": card_id, "price_cents": price} for card_id, price in fields.cards]
    sale.updated_at = utcnow()


def save(session: Session, user: User, fields: SaleFields, sale_id: int | None = None, version: int = 0) -> Waiting:
    """A new waiting sale, or a change to one. Books nothing."""
    require_writer(user, "save sales")
    fields = _checked(session, fields)
    if sale_id is None:
        sale = WaitingSale(created_by_id=user.id)
        _fill(sale, fields)
        session.add(sale)
        session.flush()
        audit.log(
            session, user, "sale.waiting", "waiting_sale", sale.id, f"{sale.buyer_name}, {dollars(total_cents(sale))}"
        )
        return _shown(session, sale)
    sale = _open(session, sale_id)
    if version != sale.version:
        raise ChangedMeanwhile("Someone else changed this sale in the meantime. Open it again to see their version.")
    _fill(sale, fields)
    sale.version += 1
    session.flush()
    audit.log(
        session,
        user,
        "sale.waiting_change",
        "waiting_sale",
        sale.id,
        f"{sale.buyer_name}, {dollars(total_cents(sale))}",
    )
    return _shown(session, sale)


def _open(session: Session, sale_id: int) -> WaitingSale:
    sale = _waiting_sale(session, sale_id)
    if sale.cancelled_at is not None:
        raise BookkeepingError(f"The sale to {sale.buyer_name} was cancelled.")
    if sale.paid_sale_id is not None:
        raise BookkeepingError(f"The sale to {sale.buyer_name} is paid and booked already.")
    return sale


def cancel(session: Session, user: User, sale_id: int) -> None:
    """Nothing was booked, so nothing is undone: the sale just leaves the list."""
    require_writer(user, "cancel sales")
    sale = _open(session, sale_id)
    sale.cancelled_at = utcnow()
    audit.log(session, user, "sale.waiting_cancel", "waiting_sale", sale.id, sale.buyer_name)
    session.flush()


def mark_paid(session: Session, user: User, sale_id: int, paid_on: date, post_now: bool) -> Sale:
    """Books it as the direct sale it is, dated the day it was paid. A second press gives back the same sale."""
    require_writer(user, "record sales")
    sale = _waiting_sale(session, sale_id)
    if sale.paid_sale_id is not None:
        return session.get(Sale, sale.paid_sale_id)
    sale = _open(session, sale_id)
    gone = _gone(session, sale)
    if gone:
        raise BookkeepingError(
            f"{', '.join(gone)} left another way since. "
            f"Take {'it' if len(gone) == 1 else 'them'} out of the sale first."
        )
    reference = (
        f"{'Cash sale' if sale.payment_method == acct.PaymentMethod.SHOW_CASH else 'Direct sale'} to {sale.buyer_name}"
    )
    booked = sales.record_direct_sale(
        session,
        user,
        entry_date=paid_on,
        reference=reference,
        cards=[sales.SoldCard(each["card_id"], each["price_cents"]) for each in sale.cards],
        payment_method=acct.PaymentMethod(sale.payment_method),
        buyer_state=sale.buyer_state,
        shipping_cents=sale.shipping_cents,
        post_now=post_now,
    )
    sale.paid_sale_id = booked.id
    audit.log(session, user, "sale.waiting_paid", "waiting_sale", sale.id, f"{sale.buyer_name}, paid {paid_on}")
    session.flush()
    return booked
