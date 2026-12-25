"""What a PayPal and a Venmo statement have in common (#145): both are read by the names in their header, and both come
out as the same rows, each with its gross amount and its fee apart.

``services/wallet_statements.py`` turns the rows into statement lines for Reconcile.
"""

from __future__ import annotations

import enum
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date

from ..errors import ImportRefused
from ..money import MoneyError, to_cents
from .common import clean, csv_rows

# A statement can have title lines above its header.
HEADER_WITHIN_ROWS = 60
VENMO_EMPTY = "(None)"
# The two lines one row becomes, as the last part of their ``dedup_key``.
GROSS, FEE = "gross", "fee"


class LineRole(enum.StrEnum):
    """What a statement line is for sure, from the type its row has. Empty for an ordinary payment."""

    PAYMENT = ""
    FEE = "fee"  # what PayPal or Venmo kept of a payment
    TRANSFER = "transfer"  # between this account and our bank


@dataclass
class WalletRow:
    """One row that comes in. ``flag`` says why a person must look at it before it is booked."""

    row_number: int
    transaction_id: str
    date: date
    description: str
    gross_cents: int
    fee_cents: int = 0  # signed as money: negative when it was kept, positive when it came back
    balance_cents: int | None = None  # after this row
    role: LineRole = LineRole.PAYMENT
    flag: str = ""
    # Not in dollars: its line waits without an amount, because the file's figure would be booked as dollars.
    is_foreign: bool = False
    # A hold and its release cancel out, so neither comes in: the other one's transaction ID.
    cancels: str = ""


@dataclass
class WalletStatement:
    rows: list[WalletRow] = field(default_factory=list)  # oldest first
    left_out: Counter[str] = field(default_factory=Counter)  # why a row stayed out, and how many did


@dataclass(frozen=True)
class SheetRow:
    """A row of the file by column name. ``number`` is its row in a spreadsheet, for messages."""

    number: int
    values: dict[str, str]

    def text(self, column: str) -> str:
        value = clean(self.values.get(column))
        return "" if value == VENMO_EMPTY else value

    def cents(self, column: str) -> int:
        try:
            return to_cents(self.text(column).removeprefix("+"))  # Venmo writes "+ $1,000.00"
        except MoneyError as error:
            raise self.refuse(f"'{self.text(column)}' in {column} is not an amount") from error

    def refuse(self, problem: str) -> ImportRefused:
        return ImportRefused(f"Row {self.number}: {problem}. Nothing was imported.")


def header_row(text: str, column: str) -> int:
    """Which row holds the header: the first one with ``column`` in it, or -1."""
    for i, row in enumerate(_rows(text)[:HEADER_WITHIN_ROWS]):
        if column in _names(row):
            return i
    return -1


def read_rows(text: str, marker: str, required: Sequence[str], what: str) -> list[SheetRow]:
    """The rows under the header, by column name: exports differ in order and in which columns they have."""
    header_at = header_row(text, marker)
    rows = _rows(text)
    names = _names(rows[header_at]) if header_at >= 0 else []
    missing = [column for column in required if column not in names]
    if missing:
        raise ImportRefused(
            f"This {what} has no column {', '.join(missing)}. Add {'it' if len(missing) == 1 else 'them'} to the "
            "download and export it again. Nothing was imported."
        )
    return [
        SheetRow(number, dict(zip(names, row, strict=False)))
        for number, row in enumerate(rows[header_at + 1 :], start=header_at + 2)
        if any(cell.strip() for cell in row)
    ]


def require_own_ids(rows: Iterable[WalletRow]) -> None:
    """The transaction ID is what keeps a row from coming in twice, so each row needs one of its own."""
    seen: dict[str, int] = {}
    for row in rows:
        if not row.transaction_id:
            raise ImportRefused(f"Row {row.row_number} has no transaction ID. Nothing was imported.")
        if row.transaction_id in seen:
            raise ImportRefused(
                f"Rows {seen[row.transaction_id]} and {row.row_number} have the same transaction ID, "
                f"{row.transaction_id}. Nothing was imported."
            )
        seen[row.transaction_id] = row.row_number


def words(*parts: str) -> str:
    """The parts of a description that are filled in, each once."""
    return " · ".join(dict.fromkeys(part for part in parts if part))


def _rows(text: str) -> list[list[str]]:
    return csv_rows(text.lstrip("\ufeff"))  # a byte-order mark would hide the first name's quotes


def _names(row: Sequence[str]) -> list[str]:
    return [cell.strip() for cell in row]
