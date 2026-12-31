"""Buying cards: purchases, bulk lots, trade-ins and grading (flowchart B1).

Each function checks the input, updates the cards and books one entry through ``booking.book``.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy.orm import Session

from ..errors import BookkeepingError, Figures
from ..models import Card, CardStatus, Channel, Contact, EntrySource, JournalEntry, User
from ..money import dollars, split_even, split_proportional
from ..permissions import Permission, require
from . import accounts as acct
from .booking import book
from .card_names import use_one_spelling
from .cards import card_leaving, create_card, load_own_card, take_one_sold
from .grading import save_submission
from .ledger import LineInput
from .lots import check_lot_date
from .sales_tax import TaxRule, home_rule


@dataclass(frozen=True)
class NewCard:
    """A card (or, with group_count > 1, a group of cheap similar cards) bought in a purchase."""

    description: str
    price_cents: int
    group_count: int = 1
    sport: str = ""
    assigned_to: str = ""
    # More ``Card`` columns: location, listed price and date, and what is printed on the card.
    details: Mapping[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class Payment:
    method: acct.PaymentMethod
    partner: str | None = None
    personal_choice: acct.PersonalPaymentChoice | None = None


@dataclass
class PurchaseResult:
    entry: JournalEntry
    cards: list[Card]
    warnings: list[str] = field(default_factory=list)


def create_new_card(session: Session, card: NewCard, entry_date: date | None) -> Card:
    """Put a card that came in on ``entry_date`` (None: nobody knows) in inventory, with everything the form said."""
    details = {"sport": card.sport, "assigned_to": card.assigned_to, **card.details}
    return create_card(session, card.description, card.price_cents, card.group_count, entry_date, details)


def record_purchase(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    cards: list[NewCard],
    cards_total_cents: int,
    payment: Payment,
    shipping_cents: int = 0,
    sales_tax_cents: int = 0,
    vendor_id: int | None = None,
    channel: Channel = Channel.NONE,
    lot: str = "",
    post_now: bool = False,
) -> PurchaseResult:
    """B1 A and B: Debit 1290 per card or group, 5300 shipping, 6391 tax; credit the payment account.
    ``channel`` is where the cards were bought (eBay, Whatnot, direct, in person), for the purchases summary. ``lot``
    groups the cards in the lot tracker; it can't be one with cards bought on another date."""
    require(user, "record purchases", Permission.BUY)
    if not cards:
        raise BookkeepingError("A purchase needs at least one card.")
    entered_total = sum(card.price_cents for card in cards)
    if entered_total != cards_total_cents:
        raise BookkeepingError(
            f"The card prices add up to {dollars(entered_total)}, but the receipt says {dollars(cards_total_cents)}. "
            "Nothing was saved yet."
        )
    check_lot_date(session, lot, entry_date)
    created = []
    for card in cards:
        new_card = create_new_card(session, card, entry_date)
        new_card.lot = lot
        created.append(new_card)
    use_one_spelling(session, user)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = [
        LineInput(inventory_id, debit_cents=card.cost_cents, description=card.description, card_id=card.id)
        for card in created
    ]
    lines += [
        LineInput(acct.account_id(session, acct.SHIPPING_AND_POSTAGE), debit_cents=shipping_cents),
        LineInput(acct.account_id(session, acct.SALES_TAX_PAID), debit_cents=sales_tax_cents),
        LineInput(
            acct.payment_account_id(session, payment.method, payment.partner, payment.personal_choice),
            credit_cents=cards_total_cents + shipping_cents + sales_tax_cents,
        ),
    ]
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.PURCHASE,
        lines=lines,
        channel=channel,
        contact_id=vendor_id,
        post_now=post_now,
    )
    return PurchaseResult(
        entry=entry, cards=created, warnings=_purchase_warnings(session, vendor_id, sales_tax_cents, payment)
    )


def _purchase_warnings(session: Session, vendor_id: int | None, sales_tax_cents: int, payment: Payment) -> list[str]:
    warnings = []
    vendor = session.get(Contact, vendor_id) if vendor_id else None
    if vendor and vendor.accepts_resale_certificate and sales_tax_cents:
        warnings.append(f"{vendor.name} accepts our resale certificate: sales tax should not have been paid.")
    if payment.method == acct.PaymentMethod.PARTNER_PERSONAL:
        warnings.append("An owner paid personally. Flagged for the approver.")
    return warnings


@dataclass(frozen=True)
class TradedCard:
    card_id: int
    credit_cents: int


def record_trade(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    cards_out: list[TradedCard],
    cards_in: list[NewCard],
    cash_paid_cents: int = 0,
    cash_received_cents: int = 0,
    cash_method: acct.PaymentMethod = acct.PaymentMethod.BANK,
    to_reseller: bool = False,
    lot: str = "",
    store_id: int | None = None,
    tax: TaxRule | None = None,
    post_now: bool = False,
) -> PurchaseResult:
    """B1 D: our cards are sold for what they counted for, and theirs are bought for that plus the cash we paid, or
    less the cash they paid us (#271). Credit 4000 and the sales tax, move our cards' cost 1290 -> 5000, debit 1290 for
    the new cards. The cash goes through ``cash_method``. ``to_reseller``: a store or dealer that sells the cards on,
    who pays no sales tax. ``tax``: the rule where the trade is made, the business's own state unless it is said."""
    require(user, "record trades", Permission.BUY)
    credits = [card.credit_cents for card in cards_out]
    if any(credit <= 0 for credit in credits):
        raise BookkeepingError("Say what each of our cards counted for.")
    _check_trade_cash(sum(credits), cash_paid_cents, cash_received_cents, cash_method)
    if cash_received_cents and not acct.can_be_paid_into(session, cash_method):
        raise BookkeepingError(f"Their cash can't come in on {acct.payment_name(session, cash_method)}.")
    new_total = sum(card.price_cents for card in cards_in)
    if new_total != (worth := sum(credits) + cash_paid_cents - cash_received_cents):
        raise BookkeepingError(
            f"The new cards add up to {dollars(new_total)}, but our cards and the cash come to {dollars(worth)}.",
            Figures.TYPED,
        )
    tax = tax or home_rule(session, entry_date)
    price, tax_cents, taxable_cents = (
        (sum(credits), 0, 0) if to_reseller else tax.trade(sum(credits), cash_received_cents)
    )
    prices = split_proportional(price, credits)
    check_lot_date(session, lot, entry_date)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    cogs_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
    sales_id = acct.account_id(session, acct.SALE_OF_GOODS)
    lines: list[LineInput] = []
    for traded, card_price in zip(cards_out, prices, strict=True):
        card = load_own_card(session, traded.card_id)
        card_leaving(session, [card], Channel.TRADE)
        cost = take_one_sold(card, Channel.TRADE)
        lines += [
            LineInput(sales_id, credit_cents=card_price, description=card.description, card_id=card.id),
            LineInput(cogs_id, debit_cents=cost, description=card.description, card_id=card.id),
            LineInput(inventory_id, credit_cents=cost, description=card.description, card_id=card.id),
        ]
    created = [create_new_card(session, card, entry_date) for card in cards_in]
    for card in created:
        card.lot = lot
    use_one_spelling(session, user)
    lines += [
        LineInput(inventory_id, debit_cents=c.cost_cents, description=c.description, card_id=c.id) for c in created
    ]
    cash_id = acct.payment_account_id(session, cash_method)
    lines += [
        LineInput(cash_id, debit_cents=cash_received_cents, credit_cents=cash_paid_cents),
        LineInput(
            acct.account_id(session, acct.SALES_TAX),
            credit_cents=tax_cents,
            tax_state=tax.state,
            taxable_cents=taxable_cents,
        ),
    ]
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.PURCHASE,
        channel=Channel.TRADE,
        lines=lines,
        contact_id=store_id,
        post_now=post_now,
    )
    return PurchaseResult(entry=entry, cards=created)


def _check_trade_cash(credit_cents: int, paid_cents: int, received_cents: int, method: acct.PaymentMethod) -> None:
    if paid_cents < 0 or received_cents < 0:
        raise BookkeepingError("The cash can't be negative. Say who pays it instead.")
    if paid_cents and received_cents:
        raise BookkeepingError("The cash on top goes one way: we pay them, or they pay us.")
    if received_cents >= credit_cents:
        raise BookkeepingError("They pay as much as our cards are worth, or more. That is a sale, not a trade.")
    if method == acct.PaymentMethod.PARTNER_PERSONAL:
        raise BookkeepingError("The cash in a trade goes through one of the business's own accounts.")


def send_to_grader(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    card_ids: list[int],
    fee_per_card_cents: int,
    shipping_and_insurance_cents: int,
    payment: Payment,
    grader: str = "",
    expected_return: date | None = None,
    post_now: bool = False,
) -> JournalEntry:
    """B1 E: each card's cost goes up by its fee plus an even share of shipping and insurance. With a grader, the
    submission is kept too, for the At grader page."""
    require(user, "record grading submissions", Permission.BUY)
    if not card_ids:
        raise BookkeepingError("Pick at least one card to send for grading.")
    cards = [load_own_card(session, card_id) for card_id in card_ids]
    card_leaving(session, cards, Channel.NONE, whole_groups=True)
    shares = split_even(shipping_and_insurance_cents, len(cards))
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = []
    for card, share in zip(cards, shares, strict=True):
        added = fee_per_card_cents + share
        card.cost_cents += added
        card.status = CardStatus.AT_GRADER
        lines.append(
            LineInput(
                inventory_id,
                debit_cents=added,
                description=f"Grading: {card.description}",
                card_id=card.id,
                is_grading=True,
            )
        )
    total = sum(line.debit_cents for line in lines)
    lines.append(
        LineInput(
            acct.payment_account_id(session, payment.method, payment.partner, payment.personal_choice),
            credit_cents=total,
        )
    )
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.PURCHASE,
        lines=lines,
        post_now=post_now,
    )
    if grader.strip():
        save_submission(
            session,
            grader=grader,
            sent_date=entry_date,
            expected_return=expected_return,
            entry=entry,
            added_cents={line.card_id: line.debit_cents for line in lines if line.is_grading},
        )
    return entry
