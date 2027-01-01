"""Figures for the Performance tab (GET /api/performance/...). Booked entries only, as in the reports."""

from __future__ import annotations

import enum
from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from ..models import (
    Account,
    AccountKind,
    Card,
    CardStatus,
    Channel,
    Contact,
    EntrySource,
    JournalEntry,
    JournalLine,
    LowValueMove,
    SaleItem,
)
from . import accounts as acct
from .completed_sales import completed_sales
from .known_names import PURCHASE_FROM
from .ledger_reports import lines_by_entry
from .reports import BOOKED_STATUSES


class PeriodLength(enum.StrEnum):
    MONTH = "month"
    QUARTER = "quarter"
    YEAR = "year"


@dataclass
class PurchaseRow:
    """Money spent on cards and collections in one period, from one vendor, on one channel."""

    period: str  # 2026-12, 2026-Q4 or 2026
    vendor_id: int | None
    vendor: str
    channel: str
    purchases: int
    cards: int  # a bulk-lot group counts as its number of cards
    cards_cents: int
    shipping_cents: int
    sales_tax_cents: int
    total_cents: int  # what was paid: cards + shipping + tax


def period_label(day: date, length: PeriodLength) -> str:
    if length == PeriodLength.MONTH:
        return f"{day.year}-{day.month:02d}"
    if length == PeriodLength.QUARTER:
        return f"{day.year}-Q{(day.month - 1) // 3 + 1}"
    return str(day.year)


def purchases_summary(session: Session, date_from: date, date_to: date, length: PeriodLength) -> list[PurchaseRow]:
    """Booked purchases (B1 A and B) that were not reversed, summed by period, vendor and channel.
    Trades and contributed cards are not money spent, so they are left out."""
    booked = (
        JournalEntry.source == EntrySource.PURCHASE,
        JournalEntry.status.in_(BOOKED_STATUSES),
        JournalEntry.reversed_by_entry_id.is_(None),
        JournalEntry.entry_date.between(date_from, date_to),
    )
    entries = session.scalars(select(JournalEntry).where(*booked)).all()
    if not entries:
        return []  # nothing bought in the app yet, so the books may not be set up either
    inventory = acct.account_id(session, acct.CARD_INVENTORY)
    shipping = acct.account_id(session, acct.SHIPPING_AND_POSTAGE)
    sales_tax = acct.account_id(session, acct.SALES_TAX_PAID)
    lines = lines_by_entry(session, *booked)
    # Asked for by query, not by a list of ids: the database takes no more than some thirty thousand of those.
    card_ids = select(JournalLine.card_id).join(JournalEntry).where(*booked)
    group_counts = dict(session.execute(select(Card.id, Card.group_count).where(Card.id.in_(card_ids))).all())
    low_value_counts = dict(
        session.execute(
            select(LowValueMove.entry_id, LowValueMove.cards).where(LowValueMove.entry_id.is_not(None))
        ).all()
    )
    vendor_names = dict(session.execute(select(Contact.id, Contact.name)).all())

    rows: dict[tuple, PurchaseRow] = {}
    for entry in entries:
        period = period_label(entry.entry_date, length)
        # The purchase screens send the vendor inside the reference, as known_names reads it too.
        typed = entry.reference.removeprefix(PURCHASE_FROM) if entry.reference.startswith(PURCHASE_FROM) else ""
        vendor = vendor_names.get(entry.contact_id, typed)
        key = (period, vendor.casefold(), entry.channel)
        if key not in rows:
            rows[key] = PurchaseRow(
                period=period,
                vendor_id=entry.contact_id,
                vendor=vendor,
                channel=entry.channel.value,
                purchases=0,
                cards=0,
                cards_cents=0,
                shipping_cents=0,
                sales_tax_cents=0,
                total_cents=0,
            )
        row = rows[key]
        debits = defaultdict(int)
        for line in lines[entry.id]:
            debits[line.account_id] += line.debit_cents
            if line.account_id == inventory and line.card_id:
                row.cards += group_counts[line.card_id]
        row.purchases += 1
        row.cards += low_value_counts.get(entry.id, 0)
        row.cards_cents += debits[inventory]
        row.shipping_cents += debits[shipping]
        row.sales_tax_cents += debits[sales_tax]
        row.total_cents += sum(line.credit_cents for line in lines[entry.id])
    return sorted(rows.values(), key=lambda row: (row.period, row.vendor.lower(), row.channel))


@dataclass(frozen=True)
class ExpenseRow:
    """One expense account's total in one month."""

    month: str  # 2026-12
    account_id: int
    code: str
    name: str
    amount_cents: int


def expenses_by_month(session: Session, date_from: date, date_to: date) -> list[ExpenseRow]:
    """Booked costs and expenses, biggest account first within a month. 5000 is left out: the cost of the cards sold
    is already in each sale's profit."""
    lines = session.execute(
        select(Account, JournalEntry.entry_date, func.sum(JournalLine.debit_cents - JournalLine.credit_cents))
        .join(JournalLine, JournalLine.account_id == Account.id)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(
            Account.kind.in_((AccountKind.COST, AccountKind.EXPENSE)),
            Account.books_as.is_distinct_from(acct.COST_OF_GOODS_SOLD),
            JournalEntry.status.in_(BOOKED_STATUSES),
            JournalEntry.entry_date.between(date_from, date_to),
        )
        .group_by(Account.id, JournalEntry.entry_date)
    )
    totals: dict[tuple[str, int], int] = defaultdict(int)
    accounts: dict[int, Account] = {}
    for account, day, amount in lines:
        accounts[account.id] = account
        totals[period_label(day, PeriodLength.MONTH), account.id] += int(amount)
    rows = [
        ExpenseRow(month, account_id, accounts[account_id].code or "", accounts[account_id].name, amount)
        for (month, account_id), amount in totals.items()
        if amount
    ]
    return sorted(rows, key=lambda row: (row.month, -row.amount_cents, row.name))


@dataclass(frozen=True)
class DataCheck:
    """What the Performance tab has to work with, so it can say what is missing instead of showing an empty figure."""

    cards: int
    recorded_sales: int  # sold cards with a date and price, whatever the dates
    sold_without_sale: int  # sold before the app, with no price or date: the inventory sheet can fill them in
    booked_expenses: int
    booked_purchases: int


def data_check(session: Session) -> DataCheck:
    has_sale = select(SaleItem.id).where(SaleItem.card_id == Card.id).exists()
    # Whatnot cards wait for their payout and traded ones never had a price in the sheet, so it can't help those.
    came_in_sold = or_(Card.sold_channel.is_(None), Card.sold_channel.not_in((Channel.WHATNOT, Channel.TRADE)))
    booked = JournalEntry.status.in_(BOOKED_STATUSES)

    def count(query: Select) -> int:
        return session.scalar(query) or 0

    return DataCheck(
        cards=count(select(func.count(Card.id))),
        recorded_sales=len(completed_sales(session, date.min, date.max)),
        sold_without_sale=count(
            select(func.count(Card.id)).where(
                Card.status == CardStatus.SOLD, Card.sheet_sold_date.is_(None), came_in_sold, ~has_sale
            )
        ),
        booked_expenses=count(
            select(func.count(JournalLine.id))
            .join(JournalEntry)
            .join(Account, Account.id == JournalLine.account_id)
            .where(booked, Account.kind == AccountKind.EXPENSE)
        ),
        booked_purchases=count(
            select(func.count(JournalEntry.id)).where(booked, JournalEntry.source == EntrySource.PURCHASE)
        ),
    )
