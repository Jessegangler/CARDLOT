"""Chart of accounts: the Xero chart copied as is, plus the few new accounts (flowchart B9 B)."""

from __future__ import annotations

import csv
from dataclasses import dataclass, replace
from importlib import resources
from itertools import count

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind
from . import accounts as acct

XERO_CHART_FILE = "chart_of_accounts.csv"
XERO_BANK_TYPE = "Bank"
CREDIT_CARD_TYPE = "Credit Card"
MONEY_ACCOUNT_TYPES = (XERO_BANK_TYPE, CREDIT_CARD_TYPE)
NOT_OURS = "-"  # ``Account.used_for`` of an account whose code is one of ours by coincidence

# Xero's account type -> the six kinds our reports group by (B9 A).
KIND_BY_XERO_TYPE: dict[str, AccountKind] = {
    "Bank": AccountKind.ASSET,
    "Accounts Receivable": AccountKind.ASSET,
    "Current Asset": AccountKind.ASSET,
    "Fixed Asset": AccountKind.ASSET,
    "Non-Current Asset": AccountKind.ASSET,
    "Accounts Payable": AccountKind.LIABILITY,
    CREDIT_CARD_TYPE: AccountKind.LIABILITY,
    "Current Liability": AccountKind.LIABILITY,
    "Non-current Liability": AccountKind.LIABILITY,
    "Unpaid Expense Claims": AccountKind.LIABILITY,
    "Sales Tax": AccountKind.LIABILITY,
    "Historical Adjustment": AccountKind.LIABILITY,
    "Rounding": AccountKind.LIABILITY,
    "Tracking": AccountKind.LIABILITY,
    "Equity": AccountKind.CAPITAL,
    "Retained Earnings": AccountKind.CAPITAL,
    "Revenue": AccountKind.INCOME,
    "Other Income": AccountKind.INCOME,
    "Direct Costs": AccountKind.COST,
    "Expense": AccountKind.EXPENSE,
    "Depreciation": AccountKind.EXPENSE,
}

# Accounts Xero does not have yet (B9 B: "free in Xero's chart"), and the inactive ones (B9 B: not used).
VENMO_ACCOUNT_NAME = "Venmo"
NEW_ACCOUNTS: list[tuple[str | None, str, str]] = [
    (None, VENMO_ACCOUNT_NAME, XERO_BANK_TYPE),
    ("2240", "Owed to Consignors", "Current Liability"),
    ("4010", "Consignment Fees Earned", "Revenue"),
    ("4111", "Whatnot Shipping Income", "Revenue"),
    ("6042", "Whatnot Selling Fees", "Expense"),
    ("6046", "Whatnot Holds & Reserves", "Expense"),
]
INACTIVE_CODES = {"2610", "3150", "4300", "5900"}

# Xero's tax rates, by the names Xero shows (B5: Michigan 6%). The choice is a label on the account, kept as Xero
# keeps it; the posting rules work out sales tax themselves.
TAX_EXEMPT = "Tax Exempt (0%)"
TAX_RATES = (TAX_EXEMPT, "Tax on Purchases (0%)", "Michigan Sales Tax (6%)")


@dataclass(frozen=True)
class ChartRow:
    code: str | None
    name: str
    xero_type: str
    description: str = ""
    tax_rate: str = TAX_EXEMPT


def read_xero_chart() -> list[ChartRow]:
    """Read the Xero chart export shipped with the app (columns *Code, *Name, *Type, *Tax Code, Description)."""
    text = resources.files("cardlot.data").joinpath(XERO_CHART_FILE).read_text(encoding="utf-8-sig")
    return [
        ChartRow(
            code=row["*Code"].strip() or None,
            name=row["*Name"].strip(),
            xero_type=row["*Type"].strip(),
            description=(row.get("Description") or "").strip(),
            tax_rate=(row.get("*Tax Code") or "").strip() or TAX_EXEMPT,
        )
        for row in csv.DictReader(text.splitlines())
    ]


def recommended_chart() -> list[ChartRow]:
    """CARDLOT's chart as exported from Xero, plus the accounts Xero does not have yet."""
    return read_xero_chart() + [ChartRow(code, name, xero_type) for code, name, xero_type in NEW_ACCOUNTS]


def add_recommended_accounts(session: Session, only: frozenset[str] | None = None) -> list[Account]:
    """Add the recommended accounts the chart does not have yet (matched by code, or by name for uncoded bank
    accounts). ``only`` limits it to those codes or names. A new install starts empty; Jesse picks this or a
    chart import (B10 D). Returns the accounts added."""
    rows = [row for row in recommended_chart() if only is None or (row.code or row.name) in only]
    existing_names = set(session.scalars(select(Account.name)))
    existing_codes = set(session.scalars(select(Account.code).where(Account.code.is_not(None))))
    added = []
    for row in rows:
        if row.name in existing_names or (row.code and row.code in existing_codes):
            continue
        account = _add(session, row)
        added.append(account)
    session.flush()
    return added


def add_for_posting(session: Session, code: str) -> Account:
    """The recommended account with ``code``, for what the posting rules book there. A chart of its own may have that
    code or name on something else already: then the new one gets the next free code, or a
    name that says whose it is."""
    row = next(row for row in recommended_chart() if row.code == code)
    for account in session.scalars(select(Account).where(Account.books_as == code)):
        account.used_for = NOT_OURS  # it has our code for something of its own
    taken_codes = set(session.scalars(select(Account.code)))
    taken_names = {name.casefold() for name in session.scalars(select(Account.name))}
    free_code = next(str(number) for number in count(int(code)) if str(number) not in taken_codes)
    name = row.name if row.name.casefold() not in taken_names else f"{row.name} (CARDLOT)"
    account = _add(session, replace(row, code=free_code, name=name))
    account.used_for = code if free_code != code else ""
    session.flush()
    return account


def account_id_to_book(session: Session, code: str) -> int:
    """The account for ``code``. The first time it is needed, a chart without it gets the recommended one."""
    found = acct.find_account_id(session, code)
    return add_for_posting(session, code).id if found is None else found


def _add(session: Session, row: ChartRow) -> Account:
    account = Account(
        code=row.code,
        name=row.name,
        kind=KIND_BY_XERO_TYPE[row.xero_type],
        xero_type=row.xero_type,
        description=row.description,
        tax_rate=row.tax_rate,
        active=row.code not in INACTIVE_CODES,
    )
    session.add(account)
    return account


def fill_missing_tax_rates(session: Session) -> None:
    """Accounts made before tax rates were kept get the recommended chart's rate, or Tax Exempt. Runs on start."""
    rate_by_key = {row.code or row.name: row.tax_rate for row in recommended_chart()}
    for account in session.scalars(select(Account).where(Account.tax_rate == "")):
        account.tax_rate = rate_by_key.get(account.code or account.name, TAX_EXEMPT)
