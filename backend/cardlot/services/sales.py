"""Sales we take ourselves: direct sales from DMs and card-show sales (flowchart B4).

eBay and Whatnot sales are booked by the payout import (B2, B3), not here.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Channel, Consignment, EntrySource, JournalEntry, Sale, SaleItem, SalePileItem, User
from ..money import split_proportional
from ..permissions import Permission, require
from . import accounts as acct
from . import consigned_sales
from .booking import book
from .cards import card_leaving, check_lowest_price, load_sellable_card, take_one_sold
from .ledger import LineInput

MICHIGAN = "MI"
MICHIGAN_SALES_TAX_RATE = Decimal("0.06")
SALE_PAYMENT_METHODS = {
    acct.PaymentMethod.PAYPAL,
    acct.PaymentMethod.VENMO,
    acct.PaymentMethod.ZELLE,
    acct.PaymentMethod.BANK,
    acct.PaymentMethod.SHOW_CASH,
}


def michigan_sales_tax_cents(taxable_cents: int, buyer_state: str) -> int:
    """B4 C: 6% of the card price for a Michigan buyer; shipping on its own line is never taxed."""
    if buyer_state.upper() != MICHIGAN:
        return 0
    return int((Decimal(taxable_cents) * MICHIGAN_SALES_TAX_RATE).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def take_tax_out(total_cents: int) -> tuple[int, int]:
    """The price and the Michigan sales tax inside what a buyer paid at a show (#233): $10.00 is $9.43 and $0.57."""
    price = (Decimal(total_cents) / (1 + MICHIGAN_SALES_TAX_RATE)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(price), total_cents - int(price)


@dataclass(frozen=True)
class SoldCard:
    card_id: int
    price_cents: int


@dataclass(frozen=True)
class SoldFromPile:
    """Low-value cards sold by count: they have no row of their own, only a price and a cost."""

    count: int
    description: str
    price_cents: int
    cost_cents: int
    deal: Consignment | None = None  # someone else's cards: how the price is shared


@dataclass(frozen=True)
class ShowSale:
    """One sale logged in show mode (B4 B)."""

    card_id: int
    price_cents: int
    payment_method: acct.PaymentMethod
    buyer_state: str = MICHIGAN


def record_direct_sale(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    cards: list[SoldCard],
    payment_method: acct.PaymentMethod,
    buyer_state: str,
    shipping_cents: int = 0,
    buyer_id: int | None = None,
    from_pile: Sequence[SoldFromPile] = (),
    post_now: bool = False,
    fee_cents: int | None = None,
) -> Sale:
    """B4 A, once paid: debit the payment account; credit 4000 per card, 4110 shipping, 2230 tax; COGS per card.
    ``fee_cents`` is what PayPal or Venmo kept, when known (#272, part 5): it goes to their fee account and comes off
    what landed in PayPal or Venmo. None leaves it for later (``add_fee``); the profit is then before fees."""
    require(user, "record sales", Permission.SELL)
    _check_payment_method(payment_method)
    if fee_cents is not None and payment_method not in acct.FEE_ACCOUNT_BY_PAYMENT_METHOD:
        raise BookkeepingError("Only PayPal and Venmo keep a fee.")
    if not cards and not from_pile:
        raise BookkeepingError("A sale needs at least one card.")
    price_cents = sum(sold.price_cents for sold in [*cards, *from_pile])
    sale = Sale(
        channel=Channel.DIRECT,
        sale_date=entry_date,
        buyer_contact_id=buyer_id,
        buyer_state=buyer_state.upper(),
        payment_method=payment_method.value,
        shipping_cents=shipping_cents,
        tax_cents=michigan_sales_tax_cents(price_cents, buyer_state),
    )
    lines = _sold_card_lines(session, user, sale, cards) + _pile_lines(session, sale, from_pile)
    lines += [
        LineInput(acct.account_id(session, acct.EBAY_SHIPPING_INCOME), credit_cents=shipping_cents),
        LineInput(acct.account_id(session, acct.SALES_TAX), credit_cents=sale.tax_cents),
        LineInput(
            acct.payment_account_id(session, payment_method),
            debit_cents=price_cents + shipping_cents + sale.tax_cents,
        ),
    ]
    if fee_cents is not None:
        lines += _fee_lines(session, sale, fee_cents)
    sale.entry_id = _book_sale(session, user, entry_date, reference, Channel.DIRECT, lines, buyer_id, post_now).id
    return sale


def _fee_lines(session: Session, sale: Sale, fee_cents: int) -> list[LineInput]:
    """The fee to its account and off the payment account, spread over the cards' net so profit counts it."""
    session.flush()
    session.refresh(sale, ["items", "pile_items"])
    prices = [item.price_cents for item in sale.items] + [pile.price_cents for pile in sale.pile_items]
    received = sum(prices) + sale.shipping_cents + sale.tax_cents
    if not 0 <= fee_cents <= received:
        raise BookkeepingError("The fee can't be below $0 or more than the buyer paid.")
    sale.fee_cents = fee_cents
    # Low-value cards sold by count take their share too; only the cards keep a net of their own.
    shares = split_proportional(fee_cents, prices)
    for item, share in zip(sale.items, shares, strict=False):
        item.net_after_fees_cents = item.price_cents - share
    if not fee_cents:
        return []
    method = acct.PaymentMethod(sale.payment_method)
    return [
        LineInput(acct.account_id(session, acct.FEE_ACCOUNT_BY_PAYMENT_METHOD[method]), debit_cents=fee_cents),
        LineInput(acct.payment_account_id(session, method), credit_cents=fee_cents),
    ]


def add_fee(
    session: Session, user: User | None, sale: Sale, fee_cents: int, entry_date: date, post_now: bool = False
) -> JournalEntry | None:
    """The fee of a sale saved without it, added later in a small entry of its own. Never a second time."""
    require(user, "add fees", Permission.SELL)
    if sale.channel != Channel.DIRECT or sale.payment_method not in acct.FEE_ACCOUNT_BY_PAYMENT_METHOD:
        raise BookkeepingError("Only a PayPal or Venmo sale we took ourselves has a fee to add.")
    if sale.fee_cents is not None:
        raise BookkeepingError("This sale's fee is in the books already.")
    lines = _fee_lines(session, sale, fee_cents)
    if not lines:
        return None
    reference = f"Fee on sale {sale.id}"
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.SALE,
        channel=Channel.DIRECT,
        lines=lines,
        contact_id=sale.buyer_contact_id,
        post_now=post_now,
    )
    sale.fee_entry_id = entry.id
    return entry


def record_show_sale(
    session: Session,
    user: User | None,
    *,
    show_date: date,
    reference: str,
    cards: list[SoldCard],
    tax_cents: int,
    payment_method: acct.PaymentMethod,
    from_pile: Sequence[SoldFromPile] = (),
    post_now: bool = False,
) -> JournalEntry:
    """One buyer at a show, booked when they pay (#233). The prices are without ``tax_cents``."""
    require(user, "record show sales", Permission.SELL)
    _check_payment_method(payment_method)
    sale = Sale(
        channel=Channel.IN_PERSON,
        sale_date=show_date,
        buyer_state=MICHIGAN,
        payment_method=payment_method.value,
        tax_cents=tax_cents,
    )
    lines = _sold_card_lines(session, user, sale, cards) + _pile_lines(session, sale, from_pile)
    lines += [
        LineInput(acct.account_id(session, acct.SALES_TAX), credit_cents=tax_cents),
        LineInput(
            acct.payment_account_id(session, payment_method),
            debit_cents=sum(sold.price_cents for sold in [*cards, *from_pile]) + tax_cents,
        ),
    ]
    entry = _book_sale(session, user, show_date, reference, Channel.IN_PERSON, lines, None, post_now)
    sale.entry_id = entry.id
    return entry


def record_show_sales(
    session: Session,
    user: User | None,
    *,
    show_date: date,
    reference: str,
    sales: list[ShowSale],
    expected_cash_cents: int,
    counted_cash_cents: int,
    post_now: bool = False,
) -> JournalEntry:
    """B4 B: one entry for the sales of a show that were logged before each sale got its own (#233), with their tax on
    top. Over or short cash goes to 9000 Clearing for Jesse to explain.

    ``expected_cash_cents`` is what the app expects in the box from cash sales (the float is already in 1280).
    """
    require(user, "record show sales", Permission.SELL)
    if not sales:
        raise BookkeepingError("No sales were logged for this show.")
    lines: list[LineInput] = []
    show_sale_records: list[Sale] = []
    for show_sale in sales:
        _check_payment_method(show_sale.payment_method)
        sale = Sale(
            channel=Channel.IN_PERSON,
            sale_date=show_date,
            buyer_state=show_sale.buyer_state.upper(),
            payment_method=show_sale.payment_method.value,
            tax_cents=michigan_sales_tax_cents(show_sale.price_cents, show_sale.buyer_state),
        )
        show_sale_records.append(sale)
        lines += _sold_card_lines(session, user, sale, [SoldCard(show_sale.card_id, show_sale.price_cents)])
        lines += [
            LineInput(acct.account_id(session, acct.SALES_TAX), credit_cents=sale.tax_cents),
            LineInput(
                acct.payment_account_id(session, show_sale.payment_method),
                debit_cents=show_sale.price_cents + sale.tax_cents,
            ),
        ]
    lines += _cash_count_lines(session, expected_cash_cents, counted_cash_cents)
    entry = _book_sale(session, user, show_date, reference, Channel.IN_PERSON, lines, None, post_now)
    for sale in show_sale_records:
        sale.entry_id = entry.id
    return entry


def record_show_cash_count(
    session: Session,
    user: User | None,
    *,
    show_date: date,
    reference: str,
    expected_cash_cents: int,
    counted_cash_cents: int,
    post_now: bool = False,
) -> JournalEntry | None:
    """B1 C: close a show with no sales (a buying show). Only an over or short count is booked, to 9000.
    Returns None when the count matches: nothing to book."""
    require(user, "close shows", Permission.SELL, Permission.BUY)
    lines = _cash_count_lines(session, expected_cash_cents, counted_cash_cents)
    if not lines:
        return None
    return _book_sale(session, user, show_date, reference, Channel.IN_PERSON, lines, None, post_now)


def _sold_card_lines(session: Session, user: User | None, sale: Sale, cards: list[SoldCard]) -> list[LineInput]:
    """Credit 4000 for the price and move the cost 1290 -> 5000, for each card; adds the items to the sale. The price
    of someone else's card goes to its owner and our fee instead (consigned_sales.py)."""
    session.add(sale)
    session.flush()
    cogs_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = []
    for sold in cards:
        card = load_sellable_card(session, sold.card_id)
        check_lowest_price(user, card, sold.price_cents)
        card_leaving(session, [card], sale.channel)
        cost = take_one_sold(card, sale.channel)
        item = SaleItem(sale_id=sale.id, card=card, price_cents=sold.price_cents, cost_cents=cost)
        consigned_sales.share_price(item)
        session.add(item)
        lines += [
            *(
                LineInput(account_id, credit_cents=cents, description=card.description, card_id=card.id)
                for account_id, cents in consigned_sales.price_parts(session, item)
            ),
            LineInput(cogs_id, debit_cents=cost, description=card.description, card_id=card.id),
            LineInput(inventory_id, credit_cents=cost, description=card.description, card_id=card.id),
        ]
    session.flush()
    return lines


def _pile_lines(session: Session, sale: Sale, from_pile: Sequence[SoldFromPile]) -> list[LineInput]:
    """The same for low-value cards sold by count. What leaves the pile itself is saved by the caller."""
    cogs_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = []
    for sold in from_pile:
        item = SalePileItem(
            description=sold.description,
            count=sold.count,
            price_cents=sold.price_cents,
            cost_cents=sold.cost_cents,
        )
        consigned_sales.share_pile_price(item, sold.deal)
        sale.pile_items.append(item)
        description = f"{sold.count:,} x {sold.description}"
        lines += [
            *(
                LineInput(account_id, credit_cents=cents, description=description)
                for account_id, cents in consigned_sales.price_parts(session, item)
            ),
            LineInput(cogs_id, debit_cents=sold.cost_cents, description=description),
            LineInput(inventory_id, credit_cents=sold.cost_cents, description=description),
        ]
    session.flush()
    return lines


def _cash_count_lines(session: Session, expected_cents: int, counted_cents: int) -> list[LineInput]:
    difference = counted_cents - expected_cents
    if difference == 0:
        return []
    cash_id = acct.account_id(session, acct.CASH_ON_HAND)
    clearing_id = acct.account_id(session, acct.CLEARING)
    description = f"Show cash {'over' if difference > 0 else 'short'}: to explain"
    if difference > 0:
        return [
            LineInput(cash_id, debit_cents=difference, description=description),
            LineInput(clearing_id, credit_cents=difference, description=description),
        ]
    return [
        LineInput(clearing_id, debit_cents=-difference, description=description),
        LineInput(cash_id, credit_cents=-difference, description=description),
    ]


def _check_payment_method(method: acct.PaymentMethod) -> None:
    if method not in SALE_PAYMENT_METHODS:
        raise BookkeepingError(f"A sale cannot be paid by {method.value}.")


def _book_sale(
    session: Session,
    user: User | None,
    entry_date: date,
    reference: str,
    channel: Channel,
    lines: list[LineInput],
    contact_id: int | None,
    post_now: bool,
) -> JournalEntry:
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.SALE,
        channel=channel,
        lines=lines,
        contact_id=contact_id,
        post_now=post_now,
    )
