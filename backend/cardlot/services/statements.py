"""Profit and Loss, Balance Sheet and Trial Balance, laid out line for line like Xero's, with earlier periods beside
the asked one (flowchart B9 C). Cash basis; only booked entries count (services/reports.py).

A statement is a list of rows that already stand in reading order, headings and totals included, so the screen, the
PDF, the spreadsheet and the year-end package all show the same thing. Amounts are whole cents, signed the way each
statement is read: income, liabilities and capital are positive.
"""

from __future__ import annotations

import enum
from calendar import monthrange
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Account, AccountKind
from . import accounts as acct
from . import business
from .reports import CREDIT_NATURE_KINDS, PROFIT_AND_LOSS_KINDS, RETAINED_EARNINGS, net_by_account, net_profit_cents

MAX_COMPARED_PERIODS = 12
# Long before the business; an earlier year is a date half typed.
EARLIEST_YEAR = 2000
CURRENT_YEAR_EARNINGS = "Current Year Earnings"

OTHER_INCOME_TYPE = "Other Income"
FIXED_ASSET_TYPE = "Fixed Asset"
NON_CURRENT_ASSET_TYPE = "Non-Current Asset"
NON_CURRENT_LIABILITY_TYPE = "Non-current Liability"


class StatementKey(enum.StrEnum):
    PROFIT_AND_LOSS = "profit-and-loss"
    BALANCE_SHEET = "balance-sheet"
    TRIAL_BALANCE = "trial-balance"


class CompareBy(enum.StrEnum):
    MONTH = "month"
    QUARTER = "quarter"
    YEAR = "year"


MONTHS_BACK = {CompareBy.MONTH: 1, CompareBy.QUARTER: 3, CompareBy.YEAR: 12}


class RowKind(enum.StrEnum):
    HEADING = "heading"
    ACCOUNT = "account"
    TOTAL = "total"
    # Gross Profit, Net Income, Total Assets: the lines a reader looks for first.
    RESULT = "result"


@dataclass(frozen=True)
class Column:
    """One amount column. The dates say which bookings its amounts hold, for a click through to them; an account's
    balance also holds what came before ``date_from``."""

    label: str
    date_from: date
    date_to: date


@dataclass(frozen=True)
class StatementRow:
    kind: RowKind
    label: str
    level: int = 0
    amounts: tuple[int | None, ...] = ()
    account_id: int | None = None
    code: str | None = None
    account_type: str = ""


@dataclass
class Statement:
    key: StatementKey
    title: str
    period: str
    columns: list[Column]
    rows: list[StatementRow] = field(default_factory=list)

    def amounts(self, label: str) -> tuple[int | None, ...]:
        """The amounts of the row with this label, for example "Net Income"."""
        return next(row.amounts for row in self.rows if row.label == label and row.kind != RowKind.HEADING)


def profit_and_loss(
    session: Session, date_from: date, date_to: date, compare: int = 0, by: CompareBy = CompareBy.MONTH
) -> Statement:
    """Income, less cost of goods sold, less operating expenses, plus other income."""
    if date_from > date_to:
        raise BookkeepingError("The start date is after the end date.")
    ranges = [
        (_months_before(date_from, back), _months_before(date_to, back)) for back in _steps_back(date_from, compare, by)
    ]
    accounts = _accounts(session)
    totals = [_reading_amounts(accounts, net_by_account(session, first, last)) for first, last in ranges]
    columns = [Column(_range_label(first, last), first, last) for first, last in ranges]
    statement = Statement(
        StatementKey.PROFIT_AND_LOSS, "Profit and Loss", _full_range_label(date_from, date_to), columns
    )

    def add(title: str, belongs: Callable[[Account], bool]) -> tuple[int, ...]:
        return _add_section(statement, title, accounts, totals, belongs)

    income = add("Income", lambda account: account.kind == AccountKind.INCOME and not _is_other_income(account))
    cost = add("Cost of Goods Sold", lambda account: account.kind == AccountKind.COST)
    gross = _minus(income, cost)
    _add_result(statement, "Gross Profit", gross)
    expenses = add("Operating Expenses", lambda account: account.kind == AccountKind.EXPENSE)
    operating = _minus(gross, expenses)
    _add_result(statement, "Operating Income", operating)
    other = _amounts_of(accounts, totals, _is_other_income)
    if any(other):
        add("Other Income", _is_other_income)
    _add_result(statement, "Net Income", _plus(operating, other))
    return statement


def balance_sheet(session: Session, as_of: date, compare: int = 0, by: CompareBy = CompareBy.MONTH) -> Statement:
    """Assets, then liabilities and equity. Equity holds this business year's profit so far; Retained Earnings holds the
    profit of earlier years that was not split yet, as Xero works them out."""
    days = [_months_before(as_of, back) for back in _steps_back(as_of, compare, by)]
    accounts = _accounts(session)
    totals = [_balances_with_profit(session, accounts, day) for day in days]
    columns = [Column(_day_label(day), business.year_start(session, day), day) for day in days]
    statement = Statement(StatementKey.BALANCE_SHEET, "Balance Sheet", f"As of {_full_day_label(as_of)}", columns)

    def add(title: str, belongs: Callable[[Account], bool]) -> tuple[int, ...]:
        return _add_section(statement, title, accounts, totals, belongs, level=1)

    def add_kind_total(label: str, kind: AccountKind) -> tuple[int, ...]:
        total = _amounts_of(accounts, totals, lambda account: account.kind == kind)
        _add_result(statement, label, total)
        return total

    _add_heading(statement, "Assets")
    long_term = {FIXED_ASSET_TYPE, NON_CURRENT_ASSET_TYPE}
    add("Cash and Cash Equivalents", lambda account: account.is_bank)
    add(
        "Other Current Assets",
        lambda account: (
            account.kind == AccountKind.ASSET and not account.is_bank and account.xero_type not in long_term
        ),
    )
    add("Fixed Assets", lambda account: account.xero_type == FIXED_ASSET_TYPE)
    add("Non-current Assets", lambda account: account.xero_type == NON_CURRENT_ASSET_TYPE)
    assets = add_kind_total("Total Assets", AccountKind.ASSET)

    _add_heading(statement, "Liabilities and Equity")
    add(
        "Current Liabilities",
        lambda account: account.kind == AccountKind.LIABILITY and account.xero_type != NON_CURRENT_LIABILITY_TYPE,
    )
    add("Non-current Liabilities", lambda account: account.xero_type == NON_CURRENT_LIABILITY_TYPE)
    liabilities = add_kind_total("Total Liabilities", AccountKind.LIABILITY)

    current_year = tuple(net_profit_cents(session, business.year_start(session, day), day) for day in days)
    equity = _amounts_of(accounts, totals, lambda account: account.kind == AccountKind.CAPITAL)
    _add_heading(statement, "Equity", level=1)
    _add_accounts(statement, accounts, totals, lambda account: account.kind == AccountKind.CAPITAL, level=2)
    statement.rows.append(StatementRow(RowKind.ACCOUNT, CURRENT_YEAR_EARNINGS, 2, current_year))
    equity = _plus(equity, current_year)
    statement.rows.append(StatementRow(RowKind.TOTAL, "Total Equity", 1, equity))
    claims = _plus(liabilities, equity)
    _add_result(statement, "Total Liabilities and Equity", claims)
    if assets != claims:
        # Every entry balances, so this can only show when the data itself is damaged. Never hide it.
        _add_result(statement, "Out of balance", _minus(assets, claims))
    return statement


def trial_balance(session: Session, as_of: date, compare: int = 0, by: CompareBy = CompareBy.MONTH) -> Statement:
    """Every account's balance as a debit or a credit. Income and expense accounts start again each business year;
    the profit of earlier years sits in Retained Earnings. Both sides must come to the same total."""
    days = [_months_before(as_of, back) for back in _steps_back(as_of, compare, by)]
    accounts = _accounts(session)
    balances = [_year_to_date_balances(session, accounts, day) for day in days]
    columns = []
    for index, day in enumerate(days):
        prefix = f"{_day_label(day)} " if index else ""
        year_start = business.year_start(session, day)
        columns += [Column(f"{prefix}{side}", year_start, day) for side in ("Debit", "Credit")]
    statement = Statement(StatementKey.TRIAL_BALANCE, "Trial Balance", f"As of {_full_day_label(as_of)}", columns)
    for account in accounts.values():
        nets = [balance.get(account.id, 0) for balance in balances]
        if any(nets):
            sides = tuple(side for net in nets for side in ((net or None, None) if net > 0 else (None, -net or None)))
            statement.rows.append(_account_row(account, 0, sides))
    totals = tuple(sum(row.amounts[index] or 0 for row in statement.rows) for index in range(len(columns)))
    _add_result(statement, "Total", totals)
    return statement


# How each account's amounts are worked out.


def _accounts(session: Session) -> dict[int, Account]:
    """Every account, archived ones included, in chart order: bank accounts have no code and come first."""
    accounts = session.scalars(select(Account)).all()
    return {account.id: account for account in sorted(accounts, key=lambda item: (item.code or "", item.name))}


def _reading_amounts(accounts: dict[int, Account], net: dict[int, int]) -> dict[int, int]:
    return {id_: -amount if accounts[id_].kind in CREDIT_NATURE_KINDS else amount for id_, amount in net.items()}


def _balances_with_profit(session: Session, accounts: dict[int, Account], day: date) -> dict[int, int]:
    """Balance sheet amounts on the day, with earlier years' profit already in Retained Earnings."""
    balances = _reading_amounts(accounts, net_by_account(session, None, day))
    retained_id = acct.account_id(session, RETAINED_EARNINGS)
    balances[retained_id] = balances.get(retained_id, 0) + _profit_before_year_of(session, day)
    return balances


def _year_to_date_balances(session: Session, accounts: dict[int, Account], day: date) -> dict[int, int]:
    """Debits minus credits per account, as a trial balance shows them."""
    all_time = net_by_account(session, None, day)
    this_year = net_by_account(session, business.year_start(session, day), day)
    balances = {
        id_: this_year.get(id_, 0) if accounts[id_].kind in PROFIT_AND_LOSS_KINDS else amount
        for id_, amount in all_time.items()
    }
    # An account whose earlier years cancel out this year is missing from the all-time totals.
    balances |= {id_: amount for id_, amount in this_year.items() if accounts[id_].kind in PROFIT_AND_LOSS_KINDS}
    retained_id = acct.account_id(session, RETAINED_EARNINGS)
    balances[retained_id] = balances.get(retained_id, 0) - _profit_before_year_of(session, day)
    return balances


def _profit_before_year_of(session: Session, day: date) -> int:
    return net_profit_cents(session, None, business.year_start(session, day) - timedelta(days=1))


def _is_other_income(account: Account) -> bool:
    return account.xero_type == OTHER_INCOME_TYPE


# Putting rows on the statement.


def _add_heading(statement: Statement, label: str, level: int = 0) -> None:
    statement.rows.append(StatementRow(RowKind.HEADING, label, level))


def _add_result(statement: Statement, label: str, amounts: tuple[int, ...]) -> None:
    statement.rows.append(StatementRow(RowKind.RESULT, label, 0, amounts))


def _add_section(
    statement: Statement,
    title: str,
    accounts: dict[int, Account],
    totals: Sequence[dict[int, int]],
    belongs: Callable[[Account], bool],
    level: int = 0,
) -> tuple[int, ...]:
    """The heading, its accounts and their total, or nothing when no account in it has an amount."""
    amounts = _amounts_of(accounts, totals, belongs)
    before = len(statement.rows)
    _add_heading(statement, title, level)
    if not _add_accounts(statement, accounts, totals, belongs, level + 1):
        del statement.rows[before:]
        return amounts
    statement.rows.append(StatementRow(RowKind.TOTAL, f"Total {title}", level, amounts))
    return amounts


def _add_accounts(
    statement: Statement,
    accounts: dict[int, Account],
    totals: Sequence[dict[int, int]],
    belongs: Callable[[Account], bool],
    level: int,
) -> int:
    """Adds the accounts that have an amount in any column; returns how many."""
    added = 0
    for account in accounts.values():
        amounts = tuple(total.get(account.id, 0) for total in totals)
        if belongs(account) and any(amounts):
            statement.rows.append(_account_row(account, level, amounts))
            added += 1
    return added


def _account_row(account: Account, level: int, amounts: tuple[int | None, ...]) -> StatementRow:
    return StatementRow(RowKind.ACCOUNT, account.name, level, amounts, account.id, account.code, account.xero_type)


def _amounts_of(
    accounts: dict[int, Account], totals: Sequence[dict[int, int]], belongs: Callable[[Account], bool]
) -> tuple[int, ...]:
    return tuple(sum(amount for id_, amount in total.items() if belongs(accounts[id_])) for total in totals)


def _plus(left: tuple[int, ...], right: tuple[int, ...]) -> tuple[int, ...]:
    return tuple(a + b for a, b in zip(left, right, strict=True))


def _minus(left: tuple[int, ...], right: tuple[int, ...]) -> tuple[int, ...]:
    return tuple(a - b for a, b in zip(left, right, strict=True))


# Dates.


def _steps_back(asked: date, compare: int, by: CompareBy) -> list[int]:
    """How many months back each column is, the asked period first."""
    if asked.year < EARLIEST_YEAR:
        raise BookkeepingError(f"Pick a date in {EARLIEST_YEAR} or later.")
    if not 0 <= compare <= MAX_COMPARED_PERIODS:
        raise BookkeepingError(f"A report compares at most {MAX_COMPARED_PERIODS} earlier periods.")
    return [step * MONTHS_BACK[by] for step in range(compare + 1)]


def _months_before(day: date, months: int) -> date:
    """The same day some months earlier. A month's last day stays a last day: Nov 30 becomes Oct 31."""
    month_index = day.year * 12 + day.month - 1 - months
    year, month = divmod(month_index, 12)
    last_day = monthrange(year, month + 1)[1]
    return date(year, month + 1, last_day if _is_month_end(day) else min(day.day, last_day))


def _is_month_end(day: date) -> bool:
    return (day + timedelta(days=1)).day == 1


def _day_label(day: date) -> str:
    return f"{day:%b} {day.day}, {day.year}"


def _full_day_label(day: date) -> str:
    return f"{day:%B} {day.day}, {day.year}"


def _range_label(first: date, last: date) -> str:
    """A whole month or year goes by its name; anything else by its dates."""
    if first.day == 1 and _is_month_end(last):
        if (first.year, first.month) == (last.year, last.month):
            return f"{first:%b %Y}"
        if first.month == 1 and last.month == 12 and first.year == last.year:
            return str(first.year)
    if first.year == last.year:
        return f"{first:%b} {first.day} to {_day_label(last)}"
    return f"{_day_label(first)} to {_day_label(last)}"


def _full_range_label(first: date, last: date) -> str:
    return f"{_full_day_label(first)} to {_full_day_label(last)}"
