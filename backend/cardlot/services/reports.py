"""Money reports from booked journal lines, cash basis (flowchart B9 C, B10 A).

Booked = posted, reconciled or locked. Drafts never appear in a report. Amounts are whole cents.
Signs: each report shows amounts the way an accountant reads them (income and liabilities positive).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind, Channel, EntryStatus, JournalEntry, JournalLine
from . import accounts as acct

BOOKED_STATUSES = (EntryStatus.POSTED, EntryStatus.RECONCILED, EntryStatus.LOCKED)
CREDIT_NATURE_KINDS = {AccountKind.LIABILITY, AccountKind.CAPITAL, AccountKind.INCOME}
PROFIT_AND_LOSS_KINDS = (AccountKind.INCOME, AccountKind.COST, AccountKind.EXPENSE)
BALANCE_SHEET_KINDS = (AccountKind.ASSET, AccountKind.LIABILITY, AccountKind.CAPITAL)
RETAINED_EARNINGS = "3000"


@dataclass
class ReportRow:
    account_id: int
    code: str | None
    name: str
    kind: str
    amount_cents: int


@dataclass
class ReportSection:
    title: str
    rows: list[ReportRow] = field(default_factory=list)

    @property
    def total_cents(self) -> int:
        return sum(row.amount_cents for row in self.rows)


@dataclass
class Report:
    key: str
    title: str
    date_from: date | None
    date_to: date
    sections: list[ReportSection]
    totals: dict[str, int]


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


def profit_and_loss(session: Session, date_from: date, date_to: date, channel: Channel | None = None) -> Report:
    """Income, cost of sales and expenses; net profit = income - cost - expenses."""
    sections = _sections(session, net_by_account(session, date_from, date_to, channel), PROFIT_AND_LOSS_KINDS)
    income, cost, expense = (section.total_cents for section in sections)
    totals = {"gross_profit_cents": income - cost, "net_profit_cents": income - cost - expense}
    title = "Profit and Loss" + (f" ({channel.value})" if channel else "")
    return Report("profit-and-loss", title, date_from, date_to, sections, totals)


def net_profit_cents(session: Session, date_from: date | None, date_to: date) -> int:
    totals = net_by_account(session, date_from, date_to)
    kinds = _kinds(session)
    # Income is credit-nature (negative net), cost and expense debit-nature: profit = -(sum of their nets).
    return -sum(amount for account_id, amount in totals.items() if kinds[account_id] in PROFIT_AND_LOSS_KINDS)


def balance_sheet(session: Session, as_of: date) -> Report:
    """Assets = liabilities + capital. Capital includes retained earnings (all earlier years' profit not yet split
    plus 3000) and this year's earnings, computed from the P&L as Xero does."""
    sections = _sections(session, net_by_account(session, None, as_of), BALANCE_SHEET_KINDS)
    year_start = date(as_of.year, 1, 1)
    current_year = net_profit_cents(session, year_start, as_of)
    earlier_years = net_profit_cents(session, None, date(as_of.year - 1, 12, 31))
    capital = sections[2]
    retained = next((row for row in capital.rows if row.code == RETAINED_EARNINGS), None)
    if retained is None:
        retained_account = session.get(Account, acct.account_id(session, RETAINED_EARNINGS))
        retained = ReportRow(retained_account.id, retained_account.code, retained_account.name, AccountKind.CAPITAL, 0)
        capital.rows.append(retained)
    retained.amount_cents += earlier_years
    capital.rows.append(ReportRow(0, None, "Current Year Earnings", AccountKind.CAPITAL.value, current_year))
    assets, liabilities, _ = (section.total_cents for section in sections)
    totals = {
        "assets_cents": assets,
        "liabilities_cents": liabilities,
        "capital_cents": capital.total_cents,
        "difference_cents": assets - liabilities - capital.total_cents,
    }
    return Report("balance-sheet", "Balance Sheet", None, as_of, sections, totals)


def trial_balance(session: Session, as_of: date) -> Report:
    """Every account with a balance, debits positive and credits negative. Must total zero."""
    totals = net_by_account(session, None, as_of)
    accounts = {account.id: account for account in session.scalars(select(Account))}
    rows = [_row(accounts[account_id], amount) for account_id, amount in totals.items()]
    rows.sort(key=lambda row: (row.code or "", row.name))
    section = ReportSection("Accounts", rows)
    debits = sum(row.amount_cents for row in rows if row.amount_cents > 0)
    credits = -sum(row.amount_cents for row in rows if row.amount_cents < 0)
    return Report(
        "trial-balance",
        "Trial Balance",
        None,
        as_of,
        [section],
        {"debit_cents": debits, "credit_cents": credits, "difference_cents": debits - credits},
    )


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


def _sections(session: Session, totals: dict[int, int], kinds: tuple[AccountKind, ...]) -> list[ReportSection]:
    accounts = {account.id: account for account in session.scalars(select(Account))}
    sections = {kind: ReportSection(kind.value.capitalize()) for kind in kinds}
    for account_id, amount in totals.items():
        account = accounts[account_id]
        if account.kind in sections:
            sections[account.kind].rows.append(_row(account, _reading_sign(account.kind, amount)))
    for section in sections.values():
        section.rows.sort(key=lambda row: (row.code or "", row.name))
    return list(sections.values())


def _row(account: Account, amount_cents: int) -> ReportRow:
    return ReportRow(account.id, account.code, account.name, account.kind.value, amount_cents)


def _reading_sign(kind: AccountKind, net_debit_cents: int) -> int:
    return -net_debit_cents if kind in CREDIT_NATURE_KINDS else net_debit_cents


def _kinds(session: Session) -> dict[int, AccountKind]:
    return {account.id: account.kind for account in session.scalars(select(Account))}
