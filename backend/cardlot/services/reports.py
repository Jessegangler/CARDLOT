"""What is booked to each account between two dates, cash basis (flowchart B9 C, B10 A).

Booked = posted, reconciled or locked. Drafts never appear in a report. Amounts are whole cents. The statements built
from these (Profit and Loss, Balance Sheet, Trial Balance) are in services/statements.py.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind, Channel, EntryStatus, JournalEntry, JournalLine

BOOKED_STATUSES = (EntryStatus.POSTED, EntryStatus.RECONCILED, EntryStatus.LOCKED)
CREDIT_NATURE_KINDS = {AccountKind.LIABILITY, AccountKind.CAPITAL, AccountKind.INCOME}
PROFIT_AND_LOSS_KINDS = (AccountKind.INCOME, AccountKind.COST, AccountKind.EXPENSE)
RETAINED_EARNINGS = "3000"


def net_by_account(
    session: Session, date_from: date | None, date_to: date, channel: Channel | None = None
) -> dict[int, int]:
    """Debits minus credits per account for booked lines in the range."""
    query = (
        select(JournalLine.account_id, func.sum(JournalLine.debit_cents - JournalLine.credit_cents))
        .join(JournalEntry)
        .where(JournalEntry.status.in_(BOOKED_STATUSES), JournalEntry.entry_date <= date_to)
        .group_by(JournalLine.account_id)
    )
    if date_from is not None:
        query = query.where(JournalEntry.entry_date >= date_from)
    if channel is not None:
        query = query.where(JournalEntry.channel == channel)
    return {account_id: int(total) for account_id, total in session.execute(query) if total}


def net_profit_cents(session: Session, date_from: date | None, date_to: date) -> int:
    totals = net_by_account(session, date_from, date_to)
    kinds = _kinds(session)
    # Income is credit-nature (negative net), cost and expense debit-nature: profit = -(sum of their nets).
    return -sum(amount for account_id, amount in totals.items() if kinds[account_id] in PROFIT_AND_LOSS_KINDS)


@dataclass
class TransactionRow:
    entry_id: int
    entry_date: date
    reference: str
    description: str
    debit_cents: int
    credit_cents: int
    running_balance_cents: int


def account_transactions(
    session: Session, account_id: int, date_from: date, date_to: date
) -> tuple[int, list[TransactionRow]]:
    """B9 C drill-down: the opening balance and every booked line on the account in the range."""
    opening = net_by_account(session, None, date_from.fromordinal(date_from.toordinal() - 1)).get(account_id, 0)
    lines = session.execute(
        select(JournalLine, JournalEntry)
        .join(JournalEntry)
        .where(
            JournalLine.account_id == account_id,
            JournalEntry.status.in_(BOOKED_STATUSES),
            JournalEntry.entry_date.between(date_from, date_to),
        )
        .order_by(JournalEntry.entry_date, JournalEntry.id, JournalLine.id)
    ).all()
    running = opening
    rows = []
    for line, entry in lines:
        running += line.debit_cents - line.credit_cents
        rows.append(
            TransactionRow(
                entry.id,
                entry.entry_date,
                entry.reference,
                line.description,
                line.debit_cents,
                line.credit_cents,
                running,
            )
        )
    return opening, rows


def _kinds(session: Session) -> dict[int, AccountKind]:
    return {account.id: account.kind for account in session.scalars(select(Account))}
