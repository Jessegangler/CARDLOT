"""Whatnot payouts, from the Ledger and its weekly reports to drafts of the sales and their cost (issue #139).

``imports/whatnot_payout_check.py`` says which rows a payout covers and whether they add up to the cent. A payout that
isn't ready is never booked. A ready one gets its lines here, and from there on it goes the way of an eBay payout
(services/ebay_payouts.py). What has no clear account, such as a tip, is held in 9000 and flagged.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..errors import ImportRefused
from ..imports.whatnot_payout import LedgerType, WeeklyRow, WeeklyType, read_files
from ..imports.whatnot_payout_check import PayoutRow, WhatnotPayout, check_payouts
from ..models import HISTORY_SOURCES, Channel, JournalEntry, JournalLine, MatchMethod, Payout, PayoutLine, User
from ..money import dollars
from ..permissions import Permission, require
from . import whatnot_matching
from .ebay_payouts import FEE, LABEL, ORDER, REFUND, attach_cards, rebuild_entries
from .payout_deposits import DEPOSIT_LAG, FindDeposit, date_by_bank, named_deposit

# How far the bank's date of a payout in the history from before CARDLOT can be from Whatnot's.
HISTORY_WINDOW = timedelta(days=7)
REVIEW_NO_ACCOUNT = "'{text}' has no account of its own yet: held in 9000 for the approver."
FEE_NAMES = {
    "commission_fee_cents": "Commission",
    "payment_processing_fee_cents": "Payment processing",
    "tax_on_commission_fee_cents": "Tax on commission",
    "tax_on_payment_processing_fee_cents": "Tax on payment processing",
}


def read_payouts(files: Sequence[tuple[str, bytes]]) -> dict[str, WhatnotPayout]:
    """Every payout in the Ledger by its reference, oldest first. Whatnot numbers no payouts, so its time is it."""
    payouts = {payout_ref(payout): payout for payout in check_payouts(read_files(files)).payouts}
    if not payouts:
        raise ImportRefused("This Whatnot Ledger has no completed payout yet. Nothing was imported.")
    return payouts


def payout_ref(payout: WhatnotPayout) -> str:
    return f"WN-{payout.payout.completed_at:%Y%m%d-%H%M%S}"


def import_payout(
    session: Session,
    user: User | None,
    payout: WhatnotPayout,
    file_name: str,
    find_deposit: FindDeposit = named_deposit,
) -> Payout:
    """Book one payout, or refuse it with every reason why it has to wait."""
    require(user, "import payouts", Permission.KEEP_BOOKS)
    _refuse_booked(session, payout)
    if not payout.ready:
        raise ImportRefused(" ".join(reason.message for reason in payout.reasons))
    paid_on = payout.payout.completed_at.date()
    rows = [(row, line) for row in payout.rows for line in _lines(row)]
    booked = Payout(
        channel=Channel.WHATNOT,
        payout_ref=payout_ref(payout),
        payout_date=paid_on,
        deposit_date=paid_on + DEPOSIT_LAG,
        net_cents=payout.rows_total_cents,
        file_amount_cents=payout.amount_cents,
        file_name=file_name,
        lines=[line for _row, line in rows],
    )
    session.add(booked)
    session.flush()
    _match(session, booked, [(line, row.weekly) for row, line in rows if line.kind == ORDER and row.weekly])
    date_by_bank(session, booked, find_deposit)
    return rebuild_entries(session, user, booked)


def _refuse_booked(session: Session, payout: WhatnotPayout) -> None:
    # The Ledger calls a refund SALES too, and that one belongs to an order that an earlier payout paid for.
    orders = [
        row.ledger.order_id
        for row in payout.rows
        if row.ledger.type == LedgerType.SALES
        and row.ledger.order_id
        and not (row.weekly and row.weekly.type == WeeklyType.ORDER_REFUND)
    ]
    same_sales = Payout.id.in_(
        select(PayoutLine.payout_id).where(PayoutLine.kind == ORDER, PayoutLine.order_number.in_(orders))
    )
    is_booked = select(Payout.id).where(
        Payout.channel == Channel.WHATNOT, or_(Payout.payout_ref == payout_ref(payout), same_sales)
    )
    if session.scalars(is_booked).first() is not None:
        raise ImportRefused("This payout is already booked.")
    paid_on = payout.payout.completed_at.date()
    in_history = (
        select(JournalEntry.id)
        .join(JournalLine)
        .where(
            JournalEntry.source.in_(HISTORY_SOURCES),
            JournalEntry.entry_date.between(paid_on, paid_on + HISTORY_WINDOW),
            JournalLine.debit_cents == payout.amount_cents,
            or_(
                func.lower(JournalEntry.reference).contains("whatnot"),
                func.lower(JournalLine.description).contains("whatnot"),
            ),
        )
    )
    if session.scalars(in_history).first() is not None:
        raise ImportRefused(f"A Whatnot payout of {dollars(payout.amount_cents)} is already in the history.")


def _lines(row: PayoutRow) -> list[PayoutLine]:
    """A sale's shipping fee is a line of its own, a label, as on an eBay payout."""
    weekly = row.weekly
    if weekly is None or weekly.type not in (WeeklyType.ORDER_EARNINGS, WeeklyType.ORDER_REFUND):
        return [_other_line(row)]
    fees = {name: -getattr(weekly, column) for column, name in FEE_NAMES.items() if getattr(weekly, column)}
    lines = []
    if weekly.price_cents:
        line = _line(row, ORDER if weekly.type == WeeklyType.ORDER_EARNINGS else REFUND)
        line.item_cents, line.fees_json = weekly.price_cents, json.dumps(fees)
        line.net_cents = weekly.price_cents + sum(fees.values())
        lines.append(line)
    elif fees:  # a giveaway has no price, so no card is sold
        lines.append(_line(row, FEE, net_cents=sum(fees.values())))
    if weekly.shipping_fee_cents:
        lines.append(_line(row, LABEL, net_cents=-weekly.shipping_fee_cents))
    return lines


def _other_line(row: PayoutRow) -> PayoutLine:
    """A tip, a charge or a correction. Only what is surely postage has an account."""
    message = row.ledger.message.casefold()
    is_shipping_charge = row.weekly is not None and row.weekly.type == WeeklyType.SHIPPING_CHARGE
    is_giveaway_postage = row.ledger.type == LedgerType.ADJUSTMENT and "deduction" in message and "giveaway" in message
    if is_shipping_charge or is_giveaway_postage:
        return _line(row, LABEL, net_cents=row.ledger.amount_cents)
    line = _line(row, row.ledger.type.value, net_cents=row.ledger.amount_cents)
    line.review_reason = REVIEW_NO_ACCOUNT.format(text=row.ledger.message or row.ledger.raw_type)
    return line


def _line(row: PayoutRow, kind: str, net_cents: int = 0) -> PayoutLine:
    ledger, weekly = row.ledger, row.weekly
    return PayoutLine(
        row_number=ledger.row_number,
        kind=kind,
        raw_type=ledger.raw_type,
        order_number=ledger.order_id,
        item_id=ledger.listing_id,
        title=weekly.title if weekly else "",
        custom_label=weekly.sku if weekly else "",
        description=ledger.message,
        hold_reason="",
        buyer_state=weekly.buyer_state if weekly else "",
        item_cents=0,
        shipping_cents=0,
        fees_json="{}",
        charity_cents=0,
        ebay_tax_cents=0,
        net_cents=net_cents,
        quantity=(weekly.quantity if weekly else 0) or None,
        review_reason="",
    )


def _match(session: Session, payout: Payout, sales: list[tuple[PayoutLine, WeeklyRow]]) -> None:
    orders = [
        whatnot_matching.Order(
            label=weekly.sku,
            title=weekly.title,
            prices=(weekly.original_price_cents, weekly.price_cents)
            if weekly.original_price_cents
            else (weekly.price_cents,),
            placed_on=weekly.placed_at.date() if weekly.placed_at else None,
            quantity=weekly.quantity or 1,
        )
        for _line, weekly in sales
    ]
    for (line, weekly), cards in zip(sales, whatnot_matching.find(session, orders), strict=True):
        if cards:
            by_label = weekly.sku == cards[0].serial
            count = (line.quantity or 1) if by_label else 1
            method = MatchMethod.CUSTOM_LABEL if by_label else MatchMethod.SHOW
            attach_cards(session, payout, line, [(card, count) for card in cards], method)
        elif (line.quantity or 1) > 1:
            line.review_reason = whatnot_matching.PICK_SEVERAL.format(count=line.quantity)
        else:
            line.review_reason = whatnot_matching.PICK_ONE
