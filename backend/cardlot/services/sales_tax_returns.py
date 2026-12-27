"""The figures for a sales tax return: one state, one filing period (flowchart B8 B, #431), and paying it."""

from __future__ import annotations

import calendar
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..errors import BookkeepingError
from ..models import Channel, EntrySource, JournalEntry, JournalLine, Sale, User
from ..permissions import Permission, require
from . import accounts as acct
from . import reports, sales_tax, selling_places
from .booking import book
from .ledger import LineInput
from .sale_changes import SaleChange, sale_changes

MONTHS_PER_YEAR = 12
MONTHS_PER_QUARTER = 3
MONTHS = {"month": 1, "quarter": MONTHS_PER_QUARTER, "year": MONTHS_PER_YEAR}
# Tax collected on sales, less tax given back on refunds; the payment to the state is not 'collected'.
# A purchase only has sales tax of ours in it when it is a trade: that is a sale of our cards too.
TAX_COLLECTING_SOURCES = (EntrySource.SALE, EntrySource.REFUND, EntrySource.PURCHASE)


@dataclass(frozen=True)
class SalesTaxReturn:
    state: str
    period: str
    taxable_cents: int
    other_states_cents: int
    shipping_left_out_cents: int
    tax_collected_cents: int
    tax_owed_cents: int


def sales_tax_return(
    session: Session, state: str, period: str, changes: Sequence[SaleChange] | None = None
) -> SalesTaxReturn:
    """eBay, Whatnot and a place of our own that collects the tax itself are left out. A refund comes off the period it
    was given in, like the tax given back with it, so a period that is over never changes. ``changes`` saves reading
    them for every period."""
    first, last = period_bounds(period)
    sales = session.scalars(
        select(Sale)
        .where(selling_places.sales_we_tax(), Sale.sale_date.between(first, last))
        .options(selectinload(Sale.items), selectinload(Sale.pile_items))
    ).all()
    # Each sale with its price and shipping; what was given back in the period is below zero.
    amounts = [
        (sale, sum(item.price_cents for item in [*sale.items, *sale.pile_items]), sale.shipping_cents) for sale in sales
    ]
    amounts += [
        (change.sale, -change.refunded_cents, -change.shipping_cents)
        for change in (sale_changes(session) if changes is None else changes)
        if selling_places.do_we_tax(change.sale) and first <= change.day <= last
    ]
    taxable = _taxed_trades_cents(session, state, first, last)
    other_states = shipping_left_out = 0
    for sale, price_cents, shipping_cents in amounts:
        taxed_here = sale.buyer_state == state and sales_tax.is_taxed(session, sale)
        if taxed_here:
            taxable += price_cents
        else:
            other_states += price_cents
        if taxed_here and sale.shipping_taxed:
            taxable += shipping_cents
        else:
            shipping_left_out += shipping_cents
    undone = select(JournalEntry.id).where(JournalEntry.source.in_(TAX_COLLECTING_SOURCES))
    collected = _tax_cents(
        session,
        state,
        JournalEntry.entry_date.between(first, last),
        or_(JournalEntry.source.in_(TAX_COLLECTING_SOURCES), JournalEntry.reverses_entry_id.in_(undone)),
    )
    owed = _tax_cents(session, state, JournalEntry.entry_date <= last)
    return SalesTaxReturn(state, period, taxable, other_states, shipping_left_out, collected, owed)


def _tax_cents(session: Session, state: str, *where: ColumnElement[bool]) -> int:
    """What was booked for ``state`` on the sales tax account. What we owe is above zero."""
    total = session.scalar(
        select(func.coalesce(func.sum(JournalLine.credit_cents - JournalLine.debit_cents), 0))
        .join(JournalEntry)
        .where(
            JournalLine.account_id == acct.account_id(session, acct.SALES_TAX),
            JournalEntry.status.in_(reports.BOOKED_STATUSES),
            sales_tax.lines_of(session, state),
            *where,
        )
    )
    return int(total)


def _taxed_trades_cents(session: Session, state: str, first: date, last: date) -> int:
    """What was taxed in trades. Like the sales above, a draft counts too, and a trade that was undone comes off the
    period it was undone in."""
    trades = select(JournalEntry.id).where(
        JournalEntry.source == EntrySource.PURCHASE, JournalEntry.channel == Channel.TRADE
    )
    lines = select(JournalLine).join(JournalEntry)
    lines = lines.where(
        JournalLine.account_id == acct.account_id(session, acct.SALES_TAX),
        sales_tax.lines_of(session, state),
        JournalEntry.entry_date.between(first, last),
        or_(JournalEntry.id.in_(trades), JournalEntry.reverses_entry_id.in_(trades)),
    )
    by_entry: dict[int, list[JournalLine]] = defaultdict(list)
    for line in session.scalars(lines.options(selectinload(JournalLine.entry).selectinload(JournalEntry.lines))):
        by_entry[line.entry_id].append(line)
    return sum(_taxed_in_trade_cents(session, tax_lines) for tax_lines in by_entry.values())


def _taxed_in_trade_cents(session: Session, tax_lines: list[JournalLine]) -> int:
    """The amount on the tax line itself, or on one from before it was kept: everything our cards sold for."""
    if all(line.taxable_cents is not None for line in tax_lines):
        return sum(line.taxable_cents if line.credit_cents else -line.taxable_cents for line in tax_lines)
    sale_of_goods = acct.account_id(session, acct.SALE_OF_GOODS)
    sold = [line for line in tax_lines[0].entry.lines if line.account_id == sale_of_goods]
    return sum(line.credit_cents - line.debit_cents for line in sold)


def pay_sales_tax(
    session: Session, user: User | None, *, entry_date: date, state: str, period: str, amount_cents: int
) -> JournalEntry:
    """B8 B: the approver pays the state. Debit 2230, credit the bank; matched in the feed."""
    require(user, "pay sales tax", Permission.POST)
    period_bounds(period)
    if amount_cents <= 0:
        raise BookkeepingError("The payment must be above zero.")
    if state not in [each.state for each in sales_tax.states(session)]:
        raise BookkeepingError(f"{state} is not on the list of states where the business collects sales tax.")
    description = f"{state} sales tax {period}"
    lines = [
        LineInput(
            acct.account_id(session, acct.SALES_TAX),
            debit_cents=amount_cents,
            description=description,
            tax_state=state,
        ),
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), credit_cents=amount_cents, description=description),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=description,
        source=EntrySource.EXPENSE,
        lines=lines,
        post_now=True,
    )


def period_bounds(period: str) -> tuple[date, date]:
    """'2026-12' is a month, '2026-Q4' a quarter and '2026' a year: the first and the last day."""
    year_text, _, part = period.upper().partition("-")
    try:
        year = int(year_text)
        if not part:
            months = range(1, MONTHS_PER_YEAR + 1)
        elif part.startswith("Q"):
            last_month = int(part[1:]) * MONTHS_PER_QUARTER
            months = range(last_month - MONTHS_PER_QUARTER + 1, last_month + 1)
        else:
            months = range(int(part), int(part) + 1)
        last_day = calendar.monthrange(year, months[-1])[1]
        return date(year, months[0], 1), date(year, months[-1], last_day)
    except ValueError as error:
        raise BookkeepingError(f"'{period}' is not a month, quarter or year, like 2026-12, 2026-Q4 or 2026.") from error


def periods_ending_between(files: str, first: date, last: date) -> list[str]:
    """The filing periods that end in a business year, oldest first: sales tax follows the calendar."""
    length = MONTHS[files]
    found = []
    year, month = first.year, first.month
    while (year, month) <= (last.year, last.month):
        if month % length == 0:
            found.append(_name(files, year, month))
        year, month = (year, month + 1) if month < MONTHS_PER_YEAR else (year + 1, 1)
    return found


def _name(files: str, year: int, last_month: int) -> str:
    if files == "year":
        return str(year)
    return f"{year}-Q{last_month // MONTHS_PER_QUARTER}" if files == "quarter" else f"{year}-{last_month:02d}"
