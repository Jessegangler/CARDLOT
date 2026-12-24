"""What people mix up with the profit, month by month: cards bought, sales tax collected and money the owners took out
(Performance › What we kept, #330). None of it is in the Profit and Loss, which has the page's other figures.

Booked entries only. One that was undone is left out together with the entry that undid it.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..models import AccountKind, EntryStatus, JournalEntry, JournalLine
from . import accounts as acct
from . import business

# Where the money for a purchase comes from, besides the bank accounts. A bill still to pay is spent too.
PAID_FROM = {acct.CASH_ON_HAND, acct.DUE_TO_MEMBER, acct.ACCOUNTS_PAYABLE}
DRAWS = set(acct.DRAWS_ACCOUNT_BY_PARTNER.values())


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
    entries = session.scalars(
        select(JournalEntry)
        .where(JournalEntry.entry_date.between(first, last))
        .options(selectinload(JournalEntry.lines).selectinload(JournalLine.account))
    )
    for entry in entries:
        month = months[(entry.entry_date.year - year) * 12 + entry.entry_date.month - first.month]
        if entry.status == EntryStatus.DRAFT:
            month.drafts += 1
            continue
        month.booked += 1
        if entry.reversed_by_entry_id or entry.reverses_entry_id:
            continue
        month.new_cards_cents += _spent_on_cards(entry)
        month.sales_tax_cents += _tax_collected(entry)
        # Debits only: the year's profit split credits these accounts to close them.
        month.draws_cents += sum(line.debit_cents for line in entry.lines if line.account.code in DRAWS)
    return months


def _spent_on_cards(entry: JournalEntry) -> int:
    """What was paid for cards that went into stock. Of a trade, only the cash that went with it; cards an owner put in
    or a buyer sent back cost nothing."""
    if _net(line for line in entry.lines if line.account.code == acct.COST_OF_GOODS_SOLD) < 0:
        return 0
    into_stock = _net(line for line in entry.lines if line.account.code == acct.CARD_INVENTORY)
    paid = -_net(line for line in entry.lines if line.account.is_bank or line.account.code in PAID_FROM)
    return max(0, min(into_stock, paid))


def _tax_collected(entry: JournalEntry) -> int:
    """Sales tax on sales, less what refunds gave back. Paying the state is neither: no sale is in that entry."""
    tax = -_net(line for line in entry.lines if line.account.code == acct.SALES_TAX)
    has_sale = any(line.account.kind == AccountKind.INCOME for line in entry.lines)
    return tax if tax > 0 or has_sale else 0


def _net(lines: Iterable[JournalLine]) -> int:
    return sum(line.debit_cents - line.credit_cents for line in lines)
