"""Sales waiting for payment (#272, part 4): a DM or in-person sale whose invoice went out, kept on the server so it's
there after a refresh and for every partner. Waiting books nothing and sells no card. "Paid" books it the same way as
"Paid: save the sale" (``pile_sales.record_direct_sale``), with the day it was paid, once however often it's pressed.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError, ChangedMeanwhile, NotFound
from ..models import Card, Channel, JournalEntry, Sale, User, WaitingSale, as_utc, utcnow
from ..money import dollars
from ..permissions import Permission, require
from . import accounts as acct
from . import below_lowest, business, low_value_cards, pile_sales, sales, sales_tax
from .cards import SELLABLE_STATUSES
from .named_piles import check_pile
from .pile_sales import PileCards

PAYMENTS = (acct.PaymentMethod.SHOW_CASH, acct.PaymentMethod.PAYPAL, acct.PaymentMethod.VENMO, acct.PaymentMethod.ZELLE)
FEE_DAYS = 90  # how long a sale without its fee stays on the list to fill in


@dataclass
class SaleFields:
    buyer_name: str
    buyer_state: str = ""
    payment_method: str = "paypal"
    shipping_cents: int = 0
    cards: list[tuple[int, int]] = field(default_factory=list)  # (card id, price in cents)
    from_pile: list[PileCards] = field(default_factory=list)


@dataclass(frozen=True)
class Waiting:
    sale: WaitingSale
    total_cents: int
    # Cards in it that were sold, traded or sent off elsewhere since: it can't be marked paid with them in it.
    gone: list[str]


def _checked(session: Session, fields: SaleFields) -> SaleFields:
    fields.buyer_name = fields.buyer_name.strip()
    fields.buyer_state = fields.buyer_state.strip().upper() or sales_tax.home_state(session)
    if not fields.buyer_name:
        raise BookkeepingError("Enter the buyer's name.")
    if len(fields.buyer_state) != 2 or not fields.buyer_state.isalpha():
        raise BookkeepingError("Enter the buyer's state as two letters, like OH.")
    if fields.payment_method not in PAYMENTS and not _is_own_account(session, fields.payment_method):
        raise BookkeepingError(
            "The buyer pays with cash, PayPal, Venmo, Zelle or into another account of the business."
        )
    if fields.shipping_cents < 0:
        raise BookkeepingError("Shipping can't be negative.")
    # Refuses a sale whose tax isn't known yet, before an invoice goes out.
    sales_tax.rule(session, fields.buyer_state, business.today(session)).taxes_shipping(fields.shipping_cents)
    if not fields.cards and not fields.from_pile:
        raise BookkeepingError("Add at least one card.")
    if len({card_id for card_id, _ in fields.cards}) != len(fields.cards):
        raise BookkeepingError("A card is in the sale twice.")
    for card_id, price in fields.cards:
        card = session.get(Card, card_id)
        if card is None:
            raise NotFound("This card isn't in CARDLOT any more. Nothing was changed. Load this page again.")
        if price <= 0:
            raise BookkeepingError(f"{card.serial} needs a price.")
    if any(each.count < 1 for each in fields.from_pile):
        raise BookkeepingError("Say how many low-value cards were sold.")
    if any(each.price_cents <= 0 for each in fields.from_pile):
        raise BookkeepingError("Say what the low-value cards were sold for.")
    for pile_id in {each.pile_id for each in fields.from_pile}:
        check_pile(session, pile_id)
        left = low_value_cards.pool(session, pile_id=pile_id).cards
        if sum(each.count for each in fields.from_pile if each.pile_id == pile_id) > left:
            raise BookkeepingError(f"Only {left:,} low-value cards are left. Count the pile if there are more.")
    return fields


def _is_own_account(session: Session, payment_method: str) -> bool:
    if not acct.MONEY_ACCOUNT_PAYMENT.fullmatch(payment_method):
        return False
    return acct.can_be_paid_into(session, acct.PaymentMethod(payment_method))


def total_cents(session: Session, sale: WaitingSale) -> int:
    """What the invoice says: with the sales tax of the day it was saved."""
    saved_on = us_time.local(business.clock(session), as_utc(sale.updated_at)).date()
    rule = sales_tax.rule(session, sale.buyer_state, saved_on)
    # Saving and booking ask for a missing answer. The list must open without it.
    rule = replace(rule, shipping_taxed=bool(rule.shipping_taxed))
    return _with_tax(sale, rule)


def _cards_cents(sale: WaitingSale) -> int:
    return sum(each["price_cents"] for each in [*sale.cards, *(sale.from_pile or [])])


def _with_tax(sale: WaitingSale, rule: sales_tax.TaxRule) -> int:
    cards = _cards_cents(sale)
    return cards + sale.shipping_cents + rule.direct_sale(cards, sale.shipping_cents)


def _gone(session: Session, sale: WaitingSale) -> list[str]:
    cards = [session.get(Card, each["card_id"]) for each in sale.cards]
    return [card.serial for card in cards if card is not None and card.status not in SELLABLE_STATUSES]


def _shown(session: Session, sale: WaitingSale) -> Waiting:
    return Waiting(sale, total_cents(session, sale), _gone(session, sale))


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


def _said(session: Session, sale: WaitingSale) -> str:
    return f"{sale.buyer_name}, {dollars(total_cents(session, sale))}"


def _fill(sale: WaitingSale, fields: SaleFields) -> None:
    sale.buyer_name, sale.buyer_state = fields.buyer_name, fields.buyer_state
    sale.payment_method, sale.shipping_cents = fields.payment_method, fields.shipping_cents
    sale.cards = [{"card_id": card_id, "price_cents": price} for card_id, price in fields.cards]
    sale.from_pile = [asdict(each) for each in fields.from_pile]
    sale.updated_at = utcnow()


def save(session: Session, user: User, fields: SaleFields, sale_id: int | None = None, version: int = 0) -> Waiting:
    """A new waiting sale, or a change to one. Books nothing."""
    require(user, "save sales", Permission.SELL)
    fields = _checked(session, fields)
    for card_id, price in fields.cards:
        below_lowest.check_price(session, user, session.get(Card, card_id), price)
    if sale_id is None:
        sale = WaitingSale(created_by_id=user.id)
        _fill(sale, fields)
        session.add(sale)
        session.flush()
        audit.log(session, user, "sale.waiting", "waiting_sale", sale.id, _said(session, sale))
        return _shown(session, sale)
    sale = _open(session, sale_id)
    if version != sale.version:
        raise ChangedMeanwhile("Someone else changed this sale in the meantime. Open it again to see their version.")
    _fill(sale, fields)
    sale.version += 1
    session.flush()
    audit.log(session, user, "sale.waiting_change", "waiting_sale", sale.id, _said(session, sale))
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
    require(user, "cancel sales", Permission.REFUND)
    sale = _open(session, sale_id)
    sale.cancelled_at = utcnow()
    audit.log(session, user, "sale.waiting_cancel", "waiting_sale", sale.id, sale.buyer_name)
    session.flush()


def mark_paid(
    session: Session, user: User, sale_id: int, paid_on: date, post_now: bool, fee_cents: int | None = None
) -> Sale:
    """Books it as the direct sale it is, dated the day it was paid. A second press gives back the same sale.
    ``fee_cents`` is what PayPal or Venmo kept, or None when it isn't known yet."""
    require(user, "record sales", Permission.SELL)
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
    invoiced = total_cents(session, sale)
    if invoiced != _with_tax(sale, sales_tax.rule(session, sale.buyer_state, paid_on)):
        raise BookkeepingError(
            f"The sales tax for {sale.buyer_state} on {paid_on} isn't the one on the invoice of "
            f"{dollars(invoiced)}. Open the sale and save it again to see what the buyer has to pay."
        )
    booked = pile_sales.record_direct_sale(
        session,
        user,
        entry_date=paid_on,
        reference=reference,
        cards=[sales.SoldCard(each["card_id"], each["price_cents"]) for each in sale.cards],
        from_pile=[PileCards(**each) for each in sale.from_pile or []],
        payment_method=acct.PaymentMethod(sale.payment_method),
        buyer_state=sale.buyer_state,
        shipping_cents=sale.shipping_cents,
        post_now=post_now,
        fee_cents=fee_cents,
    )
    sale.paid_sale_id = booked.id
    audit.log(session, user, "sale.waiting_paid", "waiting_sale", sale.id, f"{sale.buyer_name}, paid {paid_on}")
    session.flush()
    return booked


@dataclass(frozen=True)
class WithoutFee:
    sale_id: int
    sale_date: date
    reference: str  # "Direct sale to TEST Buyer"
    payment_method: str
    received_cents: int


def without_fee(session: Session, today: date) -> list[WithoutFee]:
    """Our own PayPal and Venmo sales whose fee isn't entered yet, newest first, so their profit is before fees. One
    that was undone has no fee to add."""
    rows = session.execute(
        select(Sale, JournalEntry)
        .join(JournalEntry, JournalEntry.id == Sale.entry_id)
        .where(
            Sale.channel == Channel.DIRECT,
            Sale.payment_method.in_([method.value for method in acct.FEE_ACCOUNT_BY_PAYMENT_METHOD]),
            Sale.fee_cents.is_(None),
            Sale.sale_date >= today - timedelta(days=FEE_DAYS),
            JournalEntry.reversed_by_entry_id.is_(None),
        )
        .order_by(Sale.sale_date.desc(), Sale.id.desc())
    )
    return [
        WithoutFee(
            sale.id,
            sale.sale_date,
            entry.reference,
            sale.payment_method,
            sum(sold.price_cents for sold in [*sale.items, *sale.pile_items]) + sale.shipping_cents + sale.tax_cents,
        )
        for sale, entry in rows
    ]
