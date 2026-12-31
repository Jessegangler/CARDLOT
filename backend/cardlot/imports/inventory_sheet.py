"""The Google Sheet inventory (File > Download > Excel or CSV), flowchart B10 D 'Load the cards'.

Columns used (header row starts with 'Card Details'): Card Details, Details (the lot), Purchase Date,
Purchase Price, Listed Date, Sold Date, Sold Price. Read when present: Price after fees (what the card cost with
shipping and tax), Listed Price, Sold Price After Fee, and the notes, which are in the column without a heading after
Profit. Profit itself is not read: the app works it out. Capitals in the headings do not matter. Blank rows are skipped.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from ..errors import ImportRefused
from ..money import MoneyError, to_cents
from .common import parse_date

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
COST_AFTER_FEES = "Price after fees"
LISTED_PRICE = "Listed Price"
SOLD_NET = "Sold Price After Fee"
PROFIT = "Profit (+/-)"
CSV_DATE_FORMATS = ("%m/%d/%Y", "%m/%d/%y", "%Y-%m-%d")
NOT_APPLICABLE = {"", "NA", "N/A", "--"}


@dataclass
class SheetCard:
    row_number: int
    description: str
    lot: str
    purchase_date: date | None
    cost_cents: int
    purchase_fees_cents: int | None  # None when the sheet does not say, or gives less than the price
    listed_date: date | None
    listed_price_cents: int | None
    sold_date: date | None
    sold_price_cents: int
    sold_net_cents: int | None  # after fees and shipping; None when the sheet does not say
    note: str

    @property
    def listed(self) -> bool:
        return self.listed_date is not None

    @property
    def sold(self) -> bool:
        return self.sold_date is not None and not self.came_back

    @property
    def came_back(self) -> bool:
        """The sale fell through and the card is ours again: "lost in mail but returned, so re listed"."""
        return self.sold_date is not None and self.sold_price_cents == 0 and "returned" in self.note.lower()

    @property
    def lost(self) -> bool:
        """Sold at $0, or noted as lost in the mail (the buyer is refunded) and not returned to us."""
        note = self.note.lower()
        return self.sold and (self.sold_price_cents == 0 or ("lost" in note and "returned" not in note))

    @property
    def traded(self) -> bool:
        return self.sold and "traded" in self.note.lower()


def looks_like(rows: list[list[object]]) -> bool:
    return bool(rows and rows[0]) and _heading(rows[0][0]) == _heading(HEADER_FIRST)


def parse(rows: list[list[object]]) -> list[SheetCard]:
    if not looks_like(rows):
        raise ImportRefused(
            "This is not the inventory sheet: the first column must be 'Card Details'. Nothing was imported."
        )
    header = {_heading(name): i for i, name in enumerate(rows[0])}
    missing = [name for name in COLUMNS.values() if _heading(name) not in header]
    if missing:
        raise ImportRefused(f"The inventory sheet is missing columns: {', '.join(missing)}. Nothing was imported.")
    index = {key: header[_heading(name)] for key, name in COLUMNS.items()}
    after_fees_index, listed_price_index, net_index = (
        header.get(_heading(name)) for name in (COST_AFTER_FEES, LISTED_PRICE, SOLD_NET)
    )
    note_index = _note_index(rows[0], header)
    cards = []
    for number, row in enumerate(rows[1:], start=2):
        description = _text(row, index["description"])
        if not description:
            continue
        try:
            cost = to_cents(_blank_if_na(row[index["purchase_price"]]))
            sold_price = to_cents(_blank_if_na(row[index["sold_price"]]))
            net_value = _blank_if_na(row[net_index]) if net_index is not None else None
            sold_net = None if net_value is None else to_cents(net_value)
        except MoneyError as exc:
            raise ImportRefused(f"Row {number}: {exc}. Nothing was imported.") from exc
        cards.append(
            SheetCard(
                row_number=number,
                description=description,
                lot=_text(row, index["lot"]),
                purchase_date=_date(row[index["purchase_date"]]),
                cost_cents=cost,
                purchase_fees_cents=_purchase_fees(row, after_fees_index, cost),
                listed_date=_date(row[index["listed_date"]]),
                listed_price_cents=_optional_cents(row, listed_price_index),
                sold_date=_date(row[index["sold_date"]]),
                sold_price_cents=sold_price,
                sold_net_cents=sold_net,
                note=_text(row, note_index) if note_index is not None else "",
            )
        )
    if not cards:
        raise ImportRefused("The inventory sheet has no cards. Nothing was imported.")
    return cards


def _note_index(header_row: list[object], header: dict[str, int]) -> int | None:
    """The notes column has no heading: it is the one right after Profit."""
    index = header.get(_heading(PROFIT), len(header_row)) + 1
    return index if index < len(header_row) and not str(header_row[index] or "").strip() else None


def _heading(value: object) -> str:
    return " ".join(str(value or "").replace("\ufeff", "").split()).casefold()


def _purchase_fees(row: list[object], index: int | None, cost_cents: int) -> int | None:
    """What was paid on top of the price. Fees never make a card cheaper, so a lower price after fees is a typing
    slip and is left out."""
    after_fees = _optional_cents(row, index)
    return None if after_fees is None or after_fees < cost_cents else after_fees - cost_cents


def _optional_cents(row: list[object], index: int | None) -> int | None:
    """None when there is no price. These prices are not in the books, so a typing slip in one (the sheet has a
    lone ".") leaves it blank instead of refusing the whole sheet."""
    value = _blank_if_na(row[index]) if index is not None and index < len(row) else None
    if value is None:
        return None
    try:
        return to_cents(value)
    except MoneyError:
        return None


def _text(row: list[object], i: int) -> str:
    return str(row[i]).strip() if i < len(row) and row[i] is not None else ""


def _blank_if_na(value: object) -> object:
    return None if str(value or "").strip().upper() in NOT_APPLICABLE else value


def _date(value: object) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return parse_date(value, CSV_DATE_FORMATS)
    except ImportRefused:
        return None  # "NA", or a typing slip such as a lone "."
