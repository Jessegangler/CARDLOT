"""eBay payout / transaction report CSV (Seller Hub > Payments > Reports).

Checked against a real file (flowchart B10 C):
* notes rows on top; the header row starts with 'Transaction creation date';
* a line '"Amount","41.03 USD"' above the header is the payout total (used for check 1);
* '--' means empty; dates look like 'Dec 10, 2026';
* fee columns are negative on orders and positive when eBay gives them back.

The same parser reads the eBay monthly transaction report (same columns, several payouts).
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from datetime import date

from ..errors import ImportRefused
from .common import clean, csv_rows, decode, find_header, parse_date, read_amount, require_columns

HEADER_FIRST = "Transaction creation date"

# Our field -> eBay's column name. Editable in Settings (column_maps table) if eBay renames one.
DEFAULT_MAP: dict[str, str] = {
    "date": "Transaction creation date",
    "type": "Type",
    "order_number": "Order number",
    "buyer_state": "Ship to province/region/state",
    "net": "Net amount",
    "payout_date": "Payout date",
    "payout_id": "Payout ID",
    "hold_reason": "Reason for hold",
    "item_id": "Item ID",
    "title": "Item title",
    "custom_label": "Custom label",
    "quantity": "Quantity",
    "item_subtotal": "Item subtotal",
    "shipping": "Shipping and handling",
    "ebay_tax": "eBay collected tax",
    "charity": "Charity donation",
    "gross": "Gross transaction amount",
    "reference_id": "Reference ID",
    "description": "Description",
}

# Columns that say who bought a card and where they live. Only the state is needed, for sales tax.
BUYER_COLUMN_STARTS = ("buyer", "ship to")

# Every fee column in the real file: all go to 6041, one line each (B2 C).
FEE_COLUMNS = [
    "Final Value Fee - fixed",
    "Final Value Fee - variable",
    "Regulatory operating fee",
    'Very high "item not as described" fee',
    "Below standard performance fee",
    "International fee",
    "Deposit processing fee",
]

# Promoted listings, auction extras and fees for selling abroad (#476). eBay's own file has these on lines of their own;
# in its answers to CARDLOT they can also be on the order. By eBay's name (FeeTypeEnum of its Finances API).
EXTRA_FEES = {
    "AD_FEE": "Promoted listings fee",
    "PREMIUM_AD_FEES": "Promoted listings priority fee",
    "INSERTION_FEE": "Insertion fee",
    "RESERVE_PRICE_FEE": "Reserve price fee",
    "BUY_IT_NOW_FEE": "Buy It Now fee",
    "SUBTITLE_FEE": "Subtitle fee",
    "BOLD_FEE": "Bold fee",
    "GALLERY_PLUS_FEE": "Gallery Plus fee",
    "PRIVATE_LISTING_FEE": "Private listing fee",
    "AUCTION_END_EARLY_FEE": "Auction ended early fee",
    "INTERNATIONAL_LISTING_FEE": "International listing fee",
}
FEE_COLUMNS += EXTRA_FEES.values()

# eBay 'Type' -> our line kind (B2 D).
TYPE_KINDS = {
    "order": "order",
    "shipping label": "label",
    "refund": "refund",
    "claim": "refund",
    "payment dispute": "refund",
    "hold": "hold",
    "reserve": "hold",
    "other fee": "fee",
    "charge": "fee",
    "adjustment": "fee",
    "purchase": "purchase",
    "payout": "transfer",
    "secondary payout": "transfer",
    "transfer": "transfer",
}


@dataclass
class EbayRow:
    row_number: int
    kind: str
    raw_type: str
    txn_date: date | None
    order_number: str
    buyer_state: str
    net: int
    payout_date: date | None
    payout_id: str
    hold_reason: str
    item_id: str
    title: str
    custom_label: str
    quantity: int
    item: int
    shipping: int
    ebay_tax: int
    fees: dict[str, int]
    charity: int
    gross: int
    reference_id: str
    description: str


@dataclass
class EbayFile:
    seller: str
    file_amount: int | None
    rows: list[EbayRow] = field(default_factory=list)

    @property
    def payout_ids(self) -> list[str]:
        return sorted({r.payout_id for r in self.rows if r.payout_id})


def looks_like(text: str) -> bool:
    return HEADER_FIRST in text[:5000]


def without_buyers(data: bytes) -> bytes:
    """The same file with what it says about buyers left empty, except their state (#462). Exactly the same bytes
    when there is nothing to leave out."""
    rows = csv_rows(decode(data))
    header_row = find_header(rows, HEADER_FIRST)
    if header_row < 0:
        return data
    about_buyers = [i for i, name in enumerate(rows[header_row]) if _is_about_buyers(name)]
    found = False
    for row in rows[header_row + 1 :]:
        for i in about_buyers:
            if i < len(row) and clean(row[i]):
                row[i], found = "--", True
    if not found:
        return data
    out = io.StringIO()
    csv.writer(out).writerows(rows)
    return out.getvalue().encode("utf-8-sig")  # with the mark that lets Excel read accents


def _is_about_buyers(column: str) -> bool:
    name = column.strip().lower()
    return name.startswith(BUYER_COLUMN_STARTS) and name != DEFAULT_MAP["buyer_state"].lower()


def parse(data: bytes | str, column_map: dict[str, str] | None = None) -> EbayFile:
    text = data if isinstance(data, str) else decode(data)
    rows = csv_rows(text)
    cmap = {**DEFAULT_MAP, **(column_map or {})}
    h = find_header(rows, cmap["date"])
    if h < 0:
        raise ImportRefused(
            "This is not an eBay payout file: no column is called 'Transaction creation date'. Nothing was imported."
        )
    seller, amount = "", None
    for number, row in enumerate(rows[:h], start=1):
        if len(row) >= 2 and row[0].strip() == "Seller":
            seller = row[1].strip()
        if len(row) >= 2 and row[0].strip() == "Amount":
            amount = read_amount(row[1], number)
    needed = [cmap[k] for k in ("type", "net", "payout_id", "item_subtotal", "shipping", "gross")]
    idx = require_columns(rows[h], needed, "eBay payout file")
    header = [c.strip() for c in rows[h]]
    fee_idx = {name: header.index(name) for name in FEE_COLUMNS if name in header}

    def get(row: list[str], key: str) -> str:
        col = cmap[key]
        i = idx.get(col, header.index(col) if col in header else -1)
        return clean(row[i]) if 0 <= i < len(row) else ""

    result = EbayFile(seller=seller, file_amount=amount)
    for n, row in enumerate(rows[h + 1 :], start=h + 2):
        if not row or all(not c.strip() for c in row):
            continue
        raw_type = get(row, "type")
        read_fees = {name: read_amount(row[i], n) for name, i in fee_idx.items() if i < len(row)}
        fees = {name: cents for name, cents in read_fees.items() if cents}
        qty = get(row, "quantity")
        result.rows.append(
            EbayRow(
                row_number=n,
                kind=TYPE_KINDS.get(raw_type.lower(), "unknown"),
                raw_type=raw_type,
                txn_date=parse_date(get(row, "date")),
                order_number=get(row, "order_number"),
                buyer_state=get(row, "buyer_state"),
                net=read_amount(get(row, "net"), n),
                payout_date=parse_date(get(row, "payout_date")),
                payout_id=get(row, "payout_id"),
                hold_reason=get(row, "hold_reason"),
                item_id=get(row, "item_id"),
                title=get(row, "title"),
                custom_label=get(row, "custom_label"),
                quantity=int(qty) if qty.isdigit() else 0,
                item=read_amount(get(row, "item_subtotal"), n),
                shipping=read_amount(get(row, "shipping"), n),
                ebay_tax=read_amount(get(row, "ebay_tax"), n),
                fees=fees,
                charity=read_amount(get(row, "charity"), n),
                gross=read_amount(get(row, "gross"), n),
                reference_id=get(row, "reference_id"),
                description=get(row, "description"),
            )
        )
    if not result.rows:
        raise ImportRefused("The eBay file has no sales, fees or refunds in it. Nothing was imported.")
    return result
