"""What people mix up with the profit, month by month: cards bought, sales tax collected and money the owners took out
(Performance › What we kept, #330). None of it is in the Profit and Loss, which has the page's other figures.

Booked entries only. One that was undone is left out together with the entry that undid it.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from sqlalchemy import Row, select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind, EntryStatus, JournalEntry, JournalLine
from . import accounts as acct
from . import business, owner_accounts
from .chart import MONEY_ACCOUNT_TYPES

# Where the money for a purchase comes from, besides the bank accounts. A bill still to pay is spent too.
PAID_FROM = {acct.CASH_ON_HAND, acct.DUE_TO_MEMBER, acct.ACCOUNTS_PAYABLE}


@dataclass
class MonthBeside:
    month: str  # 2026-12
    new_cards_cents: int = 0
    sales_tax_cents: int = 0
    draws_cents: int = 0
    # Entries that count, and drafts that don't count yet.
    booked: int = 0
    drafts: int = 0


def beside_profit(session: Session, year: int) -> list[MonthBeside]:
    """The twelve months of the business year, first month first."""
    first, last = business.year_bounds(session, year)
    counts = range(first.month - 1, first.month + 11)  # months since January of ``year``
    months = [MonthBeside(f"{year + count // 12}-{count % 12 + 1:02d}") for count in counts]
    entries = session.execute(
        select(
            JournalEntry.id,
            JournalEntry.entry_date,
            JournalEntry.status,
            JournalEntry.reversed_by_entry_id,
            JournalEntry.reverses_entry_id,
        ).where(JournalEntry.entry_date.between(first, last))
    )
    lines = _lines_by_entry(session, first, last)
    draws = owner_accounts.draws_codes(session)
    for entry in entries:
        month = months[(entry.entry_date.year - year) * 12 + entry.entry_date.month - first.month]
        if entry.status == EntryStatus.DRAFT:
            month.drafts += 1
            continue
        month.booked += 1
        if entry.reversed_by_entry_id or entry.reverses_entry_id:
            continue
        month.new_cards_cents += _spent_on_cards(lines[entry.id])
        month.sales_tax_cents += _tax_collected(lines[entry.id])
        # Debits only: the year's profit split credits these accounts to close them.
        month.draws_cents += sum(line.debit_cents for line in lines[entry.id] if line.books_as in draws)
    return months


def _lines_by_entry(session: Session, first: date, last: date) -> dict[int, list[Row]]:
    """Only the columns needed here: loading whole entries is slow with years of sales (#480)."""
    query = (
        select(
            JournalLine.entry_id,
            JournalLine.debit_cents,
            JournalLine.credit_cents,
            Account.books_as.label("books_as"),
            Account.kind,
            Account.xero_type,
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(JournalEntry.entry_date.between(first, last))
    )
    lines: dict[int, list[Row]] = defaultdict(list)
    for line in session.execute(query):
        lines[line.entry_id].append(line)
    return lines


def _spent_on_cards(lines: list[Row]) -> int:
    """What was paid for cards that went into stock. Of a trade, only the cash that went with it; cards an owner put in
    or a buyer sent back cost nothing."""
    if _net(line for line in lines if line.books_as == acct.COST_OF_GOODS_SOLD) < 0:
        return 0
    into_stock = _net(line for line in lines if line.books_as == acct.CARD_INVENTORY)
    paid = -_net(line for line in lines if line.xero_type in MONEY_ACCOUNT_TYPES or line.books_as in PAID_FROM)
    return max(0, min(into_stock, paid))


def _tax_collected(lines: list[Row]) -> int:
    """Sales tax on sales, less what refunds gave back. Paying the state is neither: no sale is in that entry."""
    tax = -_net(line for line in lines if line.books_as == acct.SALES_TAX)
    has_sale = any(line.kind == AccountKind.INCOME for line in lines)
    return tax if tax > 0 or has_sale else 0


def _net(lines: Iterable[Row]) -> int:
    return sum(line.debit_cents - line.credit_cents for line in lines)
