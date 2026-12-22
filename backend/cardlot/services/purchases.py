"""Buying cards: purchases, bulk lots, trade-ins and grading (flowchart B1).

Each function checks the input, updates the cards and books one entry through ``booking.book``.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Card, CardStatus, Channel, Contact, EntrySource, JournalEntry, User
from ..money import split_even
from . import accounts as acct
from .booking import book
from .card_names import use_one_spelling
from .cards import create_card, load_sellable_card, take_one_sold
from .grading import save_submission
from .ledger import LineInput, require_writer
from .lots import check_lot_date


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
    partner: acct.Partner | None = None
    personal_choice: acct.PersonalPaymentChoice | None = None


@dataclass
class PurchaseResult:
    entry: JournalEntry
    cards: list[Card]
    warnings: list[str] = field(default_factory=list)


def create_new_card(session: Session, card: NewCard, entry_date: date) -> Card:
    """Put a card that came in on ``entry_date`` in inventory, with everything the form said about it."""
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
    require_writer(user, "record purchases")
    if not cards:
        raise BookkeepingError("A purchase needs at least one card.")
    entered_total = sum(card.price_cents for card in cards)
    if entered_total != cards_total_cents:
        raise BookkeepingError(
            f"Card prices add up to {entered_total} cents but the receipt says {cards_total_cents}. Fix before saving."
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
        warnings.append(f"{vendor.name} accepts Michigan Form 3372: sales tax should not have been paid.")
    if payment.method == acct.PaymentMethod.PARTNER_PERSONAL:
        warnings.append("A partner paid personally. Flagged for Jesse.")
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
    paid_from: acct.PaymentMethod = acct.PaymentMethod.BANK,
    lot: str = "",
    store_id: int | None = None,
    post_now: bool = False,
) -> PurchaseResult:
    """B1 D: credit 4000 for the credit given on our cards, move their cost 1290 -> 5000,
    debit 1290 for the new cards at credit + cash, credit the bank for the cash, or the box at a card show."""
    require_writer(user, "record trades")
    credit_total = sum(card.credit_cents for card in cards_out)
    new_total = sum(card.price_cents for card in cards_in)
    if new_total != credit_total + cash_paid_cents:
        raise BookkeepingError(
            f"New cards cost {new_total} cents but credit plus cash is {credit_total + cash_paid_cents}."
        )
    check_lot_date(session, lot, entry_date)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    cogs_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
    sales_id = acct.account_id(session, acct.SALE_OF_GOODS)
    lines: list[LineInput] = []
    for traded in cards_out:
        card = load_sellable_card(session, traded.card_id)
        cost = take_one_sold(card, Channel.TRADE)
        lines += [
            LineInput(sales_id, credit_cents=traded.credit_cents, description=card.description, card_id=card.id),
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
    lines.append(LineInput(acct.payment_account_id(session, paid_from), credit_cents=cash_paid_cents))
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
    require_writer(user, "record grading submissions")
    if not card_ids:
        raise BookkeepingError("Pick at least one card to send for grading.")
    cards = [load_sellable_card(session, card_id) for card_id in card_ids]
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
