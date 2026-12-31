"""Reads Whatnot's two files: the Ledger and the Weekly Orders Report (issue #139).

The layouts come from Whatnot's help pages and from other sellers' tools, not from a real file of ours:
* the Ledger (Seller Hub > Ledger) has the payouts, but only net amounts. Whatnot doesn't say in which time zone its
  dates are, so they stay without one;
* the Weekly Orders Report (Financials > Statements) has prices and fees, but no payouts. One file is one week, Monday
  to Sunday in UTC, and its dates are in UTC.

Anything that differs from those layouts is refused, never guessed. Whether a payout can be booked is checked in
``whatnot_payout_check.py``.
"""

from __future__ import annotations

import csv
import io
import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum
from typing import TypeVar

from ..errors import ImportRefused
from ..money import to_cents
from .common import decode

LEDGER_COLUMNS = tuple("created_date amount listing_id order_id message status transaction_type completed_date".split())
LEDGER_DATE_FORMAT = "%b %d, %Y, %I:%M:%S %p"

# What is taken off the sale price to get the amount Whatnot adds to the balance.
WEEKLY_FEE_COLUMNS = tuple(
    "shipping_fee commission_fee payment_processing_fee tax_on_commission_fee tax_on_payment_processing_fee".split()
)
WEEKLY_NEEDED = (
    *"report_start_date transaction_completed_at_utc transaction_type order_id".split(),
    *"transaction_currency transaction_amount post_coupon_price".split(),
    *WEEKLY_FEE_COLUMNS,
)
# Known columns that a file may leave out: no amount and no match depends on them.
WEEKLY_OPTIONAL = tuple(
    "week_number order_placed_at_utc seller_id transaction_message listing_title listing_description product_category "
    "buy_format sale_type quantity_sold sku cost_of_goods livestream_id livestream_title buyer_name buyer_state "
    "buyer_country shipment_id buyer_paid original_item_price coupon_cost ledger_transaction_id "
    "order_refund_shipping_costs appealed_order_refund appealed_shipping_refund".split()
)

Kind = TypeVar("Kind", bound=StrEnum)

NO_VALUE = ("", "-", "--", "–", "—")  # Whatnot shows a dash where there is nothing


class FileKind(StrEnum):
    LEDGER = "ledger"
    WEEKLY = "weekly"


class LedgerType(StrEnum):
    SALES = "sales"
    TIP = "tip"
    ADJUSTMENT = "adjustment"
    PAYOUT = "payout"
    UNKNOWN = "unknown"


class LedgerStatus(StrEnum):
    PROCESSING = "processing"
    COMPLETED = "completed"
    UNKNOWN = "unknown"


class WeeklyType(StrEnum):
    ORDER_EARNINGS = "order_earnings"
    ORDER_REFUND = "order_refund"
    TIPS = "tips"
    SHIPPING_CHARGE = "shipping_charge"
    UNKNOWN = "unknown"


@dataclass(frozen=True)
class LedgerRow:
    row_number: int
    created_at: datetime  # no time zone: Whatnot doesn't say which one it is
    completed_at: datetime | None
    amount_cents: int
    listing_id: str
    order_id: str
    message: str
    status: LedgerStatus
    raw_status: str
    type: LedgerType
    raw_type: str


@dataclass(frozen=True)
class WeeklyRow:
    """One line of a weekly report. The buyer's name is left out on purpose: nothing needs it."""

    # Where the line was read isn't part of what it says: the same line in two reports is equal.
    file_name: str = field(compare=False)
    row_number: int = field(compare=False)
    week_start: date = field(compare=False)
    placed_at: datetime | None
    completed_at: datetime | None
    type: WeeklyType
    raw_type: str
    message: str
    order_id: str
    title: str
    sku: str
    quantity: int
    livestream_id: str
    livestream_title: str
    buyer_state: str
    currency: str
    amount_cents: int
    buyer_paid_cents: int  # with the buyer's tax and shipping, so never our sale
    original_price_cents: int  # before the coupon, or 0 when the file does not say: what the show results say
    price_cents: int  # after the coupon: this is our sale
    shipping_fee_cents: int
    commission_fee_cents: int
    payment_processing_fee_cents: int
    tax_on_commission_fee_cents: int
    tax_on_payment_processing_fee_cents: int
    transaction_id: str

    @property
    def fees_cents(self) -> tuple[int, ...]:
        return tuple(getattr(self, f"{column}_cents") for column in WEEKLY_FEE_COLUMNS)

    @property
    def adds_up(self) -> bool:
        """The price less the fees is the amount. Tips and charges usually have no price or fees, so nothing to add."""
        has_prices = self.type in (WeeklyType.ORDER_EARNINGS, WeeklyType.ORDER_REFUND)
        if not has_prices and not self.price_cents and not any(self.fees_cents):
            return True
        return self.price_cents - sum(self.fees_cents) == self.amount_cents

    @property
    def booking_facts(self) -> tuple[object, ...]:
        """What the books need from this line. Lines with the same facts can stand in for each other."""
        item = (self.raw_type.casefold(), self.order_id, self.title, self.sku, self.quantity)
        return (*item, self.currency, self.amount_cents, self.price_cents, *self.fees_cents)


@dataclass(frozen=True)
class WhatnotFiles:
    ledger: list[LedgerRow]
    weekly: list[list[WeeklyRow]]  # one list per report


def file_kind(data: bytes | str) -> FileKind | None:
    """Which Whatnot file this is, by its headings, or None if it is neither."""
    names = set(_split_header(data)[0])
    if names.issuperset(LEDGER_COLUMNS):
        return FileKind.LEDGER
    return FileKind.WEEKLY if names.issuperset(WEEKLY_NEEDED) else None


def is_ledger(data: bytes | str) -> bool:
    return file_kind(data) == FileKind.LEDGER


def read_files(files: Iterable[tuple[str, bytes]]) -> WhatnotFiles:
    """Sort (file name, content) pairs into one Ledger and its weekly reports, in any order, and read them all."""
    ledgers: dict[bytes, list[LedgerRow]] = {}  # by content, so the same file added twice is one
    weekly = []
    for name, data in files:
        kind = file_kind(data)
        if kind is None:
            raise _refused(f"{name} is not a Whatnot Ledger or Weekly Orders Report: it has other columns.")
        if kind == FileKind.LEDGER:
            ledgers[data] = parse_ledger(data)
        else:
            weekly.append(parse_weekly(data, name))
    if not ledgers:
        raise _refused("Add the Whatnot Ledger too: only the Ledger has the payouts.")
    if len(ledgers) > 1:
        raise _refused("Add one Whatnot Ledger at a time. These are two different ones.")
    return WhatnotFiles(ledger=next(iter(ledgers.values())), weekly=weekly)


def parse_ledger(data: bytes | str) -> list[LedgerRow]:
    what = "Whatnot Ledger"
    header, body, first_line = _split_header(data)
    _check_header(header, LEDGER_COLUMNS, (), what)
    rows = []
    for number, cells in _ledger_cells(header, body, first_line):
        cell = dict(zip(header, cells, strict=True))
        where = f"{what}, line {number}"
        created_at = _ledger_date(cell["created_date"], where)
        completed_at = _ledger_date(cell["completed_date"], where)
        raw_status, raw_type = _text(cell["status"]), _text(cell["transaction_type"])
        status = _known(LedgerStatus, raw_status)
        if created_at is None or (status == LedgerStatus.COMPLETED and completed_at is None):
            raise _refused(f"{where}: a date is missing.")
        rows.append(
            LedgerRow(
                row_number=number,
                created_at=created_at,
                completed_at=completed_at,
                amount_cents=_needed_cents(cell["amount"], where),
                listing_id=_text(cell["listing_id"]),
                order_id=_text(cell["order_id"]),
                message=_text(cell["message"]),
                status=status,
                raw_status=raw_status,
                type=_known(LedgerType, raw_type),
                raw_type=raw_type,
            )
        )
    if not rows:
        raise _refused("The Whatnot Ledger has no lines.")
    return rows


def parse_weekly(data: bytes | str, file_name: str = "") -> list[WeeklyRow]:
    what = f"Whatnot weekly report {file_name}".strip()
    header, body, first_line = _split_header(data)
    _check_header(header, WEEKLY_NEEDED, WEEKLY_OPTIONAL, what)
    cells_by_line = _strict_rows(body, first_line, len(header))
    if cells_by_line is None:
        raise _refused(f"{what}: one line has more or fewer cells than there are columns. Download it again.")
    rows = [
        _weekly_row(dict(zip(header, cells, strict=True)), file_name, number, f"{what}, line {number}")
        for number, cells in cells_by_line
    ]
    if not rows:
        raise _refused(f"{what} has no lines, so it doesn't say which week it is.")
    return rows


def without_buyers(data: bytes) -> bytes:
    """A weekly report with the buyers' names left empty (#462). Any other file comes back as it is."""
    if file_kind(data) != FileKind.WEEKLY:
        return data
    header, body, first_line = _split_header(data)
    rows = _strict_rows(body, first_line, len(header))
    if rows is None or "buyer_name" not in header:
        return data
    column = header.index("buyer_name")
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([name.upper() for name in header])
    writer.writerows([*cells[:column], "", *cells[column + 1 :]] for _number, cells in rows)
    return out.getvalue().encode("utf-8-sig")


def _weekly_row(cell: dict[str, str], file_name: str, number: int, where: str) -> WeeklyRow:
    def text(column: str) -> str:
        return _text(cell.get(column, ""))

    def cents(column: str) -> int:
        return _cents(cell.get(column, ""), where)

    report_start = _utc_date(cell["report_start_date"], where)
    if report_start is None:
        raise _refused(f"{where}: the report's start date is missing.")
    return WeeklyRow(
        file_name=file_name,
        row_number=number,
        week_start=monday_of(report_start),
        placed_at=_utc_date(cell.get("order_placed_at_utc", ""), where),
        completed_at=_utc_date(cell["transaction_completed_at_utc"], where),
        type=_known(WeeklyType, text("transaction_type")),
        raw_type=text("transaction_type"),
        message=text("transaction_message"),
        order_id=text("order_id"),
        title=text("listing_title"),
        sku=text("sku"),
        quantity=int(text("quantity_sold")) if text("quantity_sold").isdecimal() else 0,
        livestream_id=text("livestream_id"),
        livestream_title=text("livestream_title"),
        buyer_state=text("buyer_state"),
        currency=text("transaction_currency").upper(),
        amount_cents=_needed_cents(cell["transaction_amount"], where),
        buyer_paid_cents=cents("buyer_paid"),
        original_price_cents=cents("original_item_price"),
        price_cents=cents("post_coupon_price"),
        **{f"{column}_cents": cents(column) for column in WEEKLY_FEE_COLUMNS},
        transaction_id=text("ledger_transaction_id"),
    )


def _refused(problem: str) -> ImportRefused:
    return ImportRefused(f"{problem} Nothing was imported.")


def monday_of(moment: datetime) -> date:
    return moment.date() - timedelta(days=moment.weekday())


def _name(value: str) -> str:
    """'Order ID' and 'ORDER_ID' are the same heading or type."""
    return "_".join(value.replace("_", " ").split()).casefold()


def _split_header(data: bytes | str) -> tuple[list[str], list[str], int]:
    """The headings, the lines under them, and the line number of the first of those."""
    text = data if isinstance(data, str) else decode(data)
    lines = re.split(r"\r\n|\n|\r", text.lstrip("\ufeff"))
    for index, line in enumerate(lines):
        if line.strip():
            names = _strict_rows([line], 1, None)
            return [_name(cell) for cell in names[0][1]] if names else [], lines[index + 1 :], index + 2
    return [], [], 1


def _check_header(header: list[str], needed: tuple[str, ...], optional: tuple[str, ...], what: str) -> None:
    missing = [name for name in needed if name not in header]
    unknown = [name or "(empty)" for name in header if name not in (*needed, *optional)]
    twice = sorted({name for name in header if header.count(name) > 1})
    for problem, names in (("is missing columns", missing), ("has unknown columns", unknown), ("repeats", twice)):
        if names:
            raise _refused(f"This {what} {problem}: {', '.join(names)}.")


def _strict_rows(lines: list[str], first_line: int, width: int | None) -> list[tuple[int, list[str]]] | None:
    """Every row with its line number, or None if the file breaks the CSV rules or a row has too few or many cells."""
    reader = csv.reader(io.StringIO("\n".join(lines), newline=""), strict=True)
    try:
        rows = [(first_line + reader.line_num - 1, row) for row in reader if any(cell.strip() for cell in row)]
    except csv.Error:
        return None
    return rows if width is None or all(len(row) == width for _, row in rows) else None


def _ledger_cells(header: list[str], lines: list[str], first_line: int) -> list[tuple[int, list[str]]]:
    """The Ledger's rows, also when a card title has quotes that Whatnot didn't escape.

    Only the message holds free text. The other cells never contain a quote, so counting them off from both ends of the
    line leaves exactly the message, whatever is in it. That is the only repair; any other broken line is refused.
    """
    rows = _strict_rows(lines, first_line, len(header))
    if rows is not None:
        return rows
    before = header.index("message")
    plain_cell = r'("[^"]*"|[^",]*)'
    pattern = re.compile(",".join([plain_cell] * before + ["(.*)"] + [plain_cell] * (len(header) - before - 1)))
    rows = []
    for number, line in enumerate(lines, start=first_line):
        if not line.strip():
            continue
        match = pattern.fullmatch(line.strip())
        cells = list(match.groups()) if match else []
        if not match or (cells[before].startswith('"') and not re.fullmatch(r'".*"', cells[before])):
            raise _refused(f"Whatnot Ledger, line {number}: the cells can't be told apart, maybe by quotes in a title.")
        rows.append((number, [re.sub(r'^"(.*)"$', r"\1", cell).replace('""', '"') for cell in cells]))
    return rows


def _text(value: str) -> str:
    text = value.strip()
    return "" if text in NO_VALUE else text


def _known(kinds: type[Kind], raw: str) -> Kind:
    name = _name(raw)
    return kinds(name) if name in set(kinds) else kinds("unknown")


def _cents(value: str, where: str) -> int:
    try:
        return to_cents(_text(value))
    except (ValueError, ArithmeticError) as exc:
        raise _refused(f"{where}: '{value.strip()}' is not an amount in US dollars.") from exc


def _needed_cents(value: str, where: str) -> int:
    if not _text(value):
        raise _refused(f"{where}: the amount is missing.")
    return _cents(value, where)


def _ledger_date(value: str, where: str) -> datetime | None:
    return _date(value, where, lambda text: datetime.strptime(text, LEDGER_DATE_FORMAT))


def _utc_date(value: str, where: str) -> datetime | None:
    moment = _date(value, where, datetime.fromisoformat)
    if moment is None:
        return None
    return moment.astimezone(UTC) if moment.tzinfo else moment.replace(tzinfo=UTC)


def _date(value: str, where: str, read: Callable[[str], datetime]) -> datetime | None:
    text = " ".join(_text(value).split())  # some browsers put a special space before AM and PM
    try:
        return read(text) if text else None
    except ValueError as exc:
        raise _refused(f"{where}: could not read the date '{text}'.") from exc
