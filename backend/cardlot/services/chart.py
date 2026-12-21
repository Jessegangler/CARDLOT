"""Chart of accounts: the Xero chart copied as is, plus the few new accounts (flowchart B9 B)."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from importlib import resources

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind

XERO_CHART_FILE = "chart_of_accounts.csv"
XERO_BANK_TYPE = "Bank"

# Xero's account type -> the six kinds our reports group by (B9 A).
KIND_BY_XERO_TYPE: dict[str, AccountKind] = {
    "Bank": AccountKind.ASSET,
    "Accounts Receivable": AccountKind.ASSET,
    "Current Asset": AccountKind.ASSET,
    "Fixed Asset": AccountKind.ASSET,
    "Non-Current Asset": AccountKind.ASSET,
    "Accounts Payable": AccountKind.LIABILITY,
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


def seed_chart_of_accounts(session: Session) -> int:
    """Add every account that is missing. Safe to run on every start. Returns how many were added."""
    rows = read_xero_chart() + [ChartRow(code, name, xero_type) for code, name, xero_type in NEW_ACCOUNTS]
    _fill_missing_tax_rates(session, rows)
    existing_names = set(session.scalars(select(Account.name)))
    existing_codes = set(session.scalars(select(Account.code).where(Account.code.is_not(None))))
    added = 0
    for row in rows:
        if row.name in existing_names or (row.code and row.code in existing_codes):
            continue
        session.add(
            Account(
                code=row.code,
                name=row.name,
                kind=KIND_BY_XERO_TYPE[row.xero_type],
                xero_type=row.xero_type,
                description=row.description,
                tax_rate=row.tax_rate,
                active=row.code not in INACTIVE_CODES,
            )
        )
        added += 1
    session.flush()
    return added


def _fill_missing_tax_rates(session: Session, rows: list[ChartRow]) -> None:
    """Accounts made before tax rates were kept get Xero's rate for them, or Tax Exempt when Xero has none."""
    rate_by_key = {row.code or row.name: row.tax_rate for row in rows}
    for account in session.scalars(select(Account).where(Account.tax_rate == "")):
        account.tax_rate = rate_by_key.get(account.code or account.name, TAX_EXEMPT)
