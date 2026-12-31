"""Business bank statement CSV (real format, flowchart B7 D):

    "Date","Description","Comments","Check Number","Amount","Balance"
    "12/17/2026","EBAY O*...","","","-$166.05","$1,332.70"

Newest line first. No line ID, so a duplicate is the same date + description + amount + balance + check number.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from ..errors import ImportRefused
from .common import clean, csv_rows, decode, find_header, parse_date, read_amount, require_columns

DEFAULT_MAP = {
    "date": "Date",
    "description": "Description",
    "comments": "Comments",
    "check_number": "Check Number",
    "amount": "Amount",
    "balance": "Balance",
}


@dataclass
class BankRow:
    date: date
    description: str
    amount: int
    balance: int | None
    check_number: str = ""

    def dedup_key(self, account_id: int) -> str:
        key = self.key_without_check(account_id)
        return f"{key}|check {self.check_number}" if self.check_number else key

    def key_without_check(self, account_id: int) -> str:
        """The key without a check number, which is what every line had before check numbers were read (#373)."""
        bal = "" if self.balance is None else str(self.balance)
        return f"{account_id}|{self.date.isoformat()}|{' '.join(self.description.split()).upper()}|{self.amount}|{bal}"

    def words(self) -> str:
        """What the bank wrote, with the check number unless it is in there already."""
        if not self.check_number or self.check_number in self.description.split():
            return self.description
        return f"{self.description} (check {self.check_number})".strip()


def looks_like(text: str) -> bool:
    """Every column of the bank's own layout must be there: PayPal, Venmo and other banks also start with a date."""
    header = next(iter(csv_rows(text.lstrip("\ufeff"))), [])
    return {name.lower() for name in DEFAULT_MAP.values()} <= {clean(cell).lower() for cell in header}


def parse(data: bytes | str, column_map: dict[str, str] | None = None) -> list[BankRow]:
    text = data if isinstance(data, str) else decode(data)
    rows = csv_rows(text)
    cmap = {**DEFAULT_MAP, **(column_map or {})}
    h = find_header(rows, cmap["date"])
    if h < 0:
        raise ImportRefused("This is not a bank statement CSV: no column is called 'Date'. Nothing was imported.")
    idx = require_columns(rows[h], [cmap["date"], cmap["description"], cmap["amount"]], "bank statement")
    bal_i = idx.get(cmap["balance"])
    check_i = idx.get(cmap["check_number"])
    out: list[BankRow] = []
    for number, row in enumerate(rows[h + 1 :], start=h + 2):
        if not row or not any(c.strip() for c in row):
            continue
        d = parse_date(row[idx[cmap["date"]]])
        if d is None:
            continue
        out.append(
            BankRow(
                date=d,
                description=clean(row[idx[cmap["description"]]]),
                amount=read_amount(row[idx[cmap["amount"]]], number),
                balance=read_amount(row[bal_i], number)
                if bal_i is not None and bal_i < len(row) and clean(row[bal_i])
                else None,
                check_number=clean(row[check_i]) if check_i is not None and check_i < len(row) else "",
            )
        )
    if not out:
        raise ImportRefused("The statement has no lines. Nothing was imported.")
    return out
