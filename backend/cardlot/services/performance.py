"""Figures for the Performance tab (GET /api/performance/...). Booked entries only, as in the reports."""

from __future__ import annotations

import enum
from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..models import Card, Contact, EntrySource, JournalEntry
from . import accounts as acct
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
    entries = session.scalars(
        select(JournalEntry)
        .where(
            JournalEntry.source == EntrySource.PURCHASE,
            JournalEntry.status.in_(BOOKED_STATUSES),
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.entry_date.between(date_from, date_to),
        )
        .options(selectinload(JournalEntry.lines))
    ).all()
    inventory = acct.account_id(session, acct.CARD_INVENTORY)
    shipping = acct.account_id(session, acct.SHIPPING_AND_POSTAGE)
    sales_tax = acct.account_id(session, acct.SALES_TAX_PAID)
    card_ids = [line.card_id for entry in entries for line in entry.lines if line.card_id]
    group_counts = dict(session.execute(select(Card.id, Card.group_count).where(Card.id.in_(card_ids))).all())
    vendor_names = dict(session.execute(select(Contact.id, Contact.name)).all())

    rows: dict[tuple, PurchaseRow] = {}
    for entry in entries:
        period = period_label(entry.entry_date, length)
        key = (period, entry.contact_id, entry.channel)
        if key not in rows:
            rows[key] = PurchaseRow(
                period=period,
                vendor_id=entry.contact_id,
                vendor=vendor_names.get(entry.contact_id, ""),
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
        for line in entry.lines:
            debits[line.account_id] += line.debit_cents
            if line.account_id == inventory and line.card_id:
                row.cards += group_counts[line.card_id]
        row.purchases += 1
        row.cards_cents += debits[inventory]
        row.shipping_cents += debits[shipping]
        row.sales_tax_cents += debits[sales_tax]
        row.total_cents += entry.credit_total_cents
    return sorted(rows.values(), key=lambda row: (row.period, row.vendor.lower(), row.channel))
