"""The Google Sheet inventory (File > Download > Excel or CSV), flowchart B10 D 'Load the cards'.

Columns used (header row starts with 'Card Details'): Card Details, Details (the lot), Purchase Date,
Purchase Price, Listed Date, Sold Date, Sold Price. Blank rows are skipped.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from ..errors import ImportRefused
from ..money import MoneyError, to_cents

HEADER_FIRST = "Card Details"
COLUMNS = {
    "description": "Card Details",
    "lot": "Details",
    "purchase_date": "Purchase Date",
    "purchase_price": "Purchase Price",
    "listed_date": "Listed Date",
    "sold_date": "Sold Date",
    "sold_price": "Sold Price",
}
NOT_APPLICABLE = {"", "NA", "N/A", "--"}


@dataclass
class SheetCard:
    row_number: int
    description: str
    lot: str
    purchase_date: date | None
    cost_cents: int
    listed_date: date | None
    sold: bool
    sold_price_cents: int

    @property
    def listed(self) -> bool:
        return self.listed_date is not None


def looks_like(rows: list[list[object]]) -> bool:
    return bool(rows) and str(rows[0][0] or "").strip() == HEADER_FIRST


def parse(rows: list[list[object]]) -> list[SheetCard]:
    if not looks_like(rows):
        raise ImportRefused("This is not the inventory sheet: the first column must be 'Card Details'.")
    header = {str(name or "").strip(): i for i, name in enumerate(rows[0])}
    missing = [name for name in COLUMNS.values() if name not in header]
    if missing:
        raise ImportRefused(f"The inventory sheet is missing columns: {', '.join(missing)}. Nothing was imported.")
    index = {key: header[name] for key, name in COLUMNS.items()}
    cards = []
    for number, row in enumerate(rows[1:], start=2):
        description = _text(row, index["description"])
        if not description:
            continue
        try:
            cost = to_cents(_blank_if_na(row[index["purchase_price"]]))
            sold_price = to_cents(_blank_if_na(row[index["sold_price"]]))
        except MoneyError as exc:
            raise ImportRefused(f"Row {number}: {exc}. Nothing was imported.") from exc
        cards.append(
            SheetCard(
                row_number=number,
                description=description,
                lot=_text(row, index["lot"]),
                purchase_date=_date(row[index["purchase_date"]]),
                cost_cents=cost,
                listed_date=_date(row[index["listed_date"]]),
                sold=_date(row[index["sold_date"]]) is not None,
                sold_price_cents=sold_price,
            )
        )
    if not cards:
        raise ImportRefused("The inventory sheet has no cards.")
    return cards


def _text(row: list[object], i: int) -> str:
    return str(row[i]).strip() if i < len(row) and row[i] is not None else ""


def _blank_if_na(value: object) -> object:
    return None if str(value or "").strip().upper() in NOT_APPLICABLE else value


def _date(value: object) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return None
