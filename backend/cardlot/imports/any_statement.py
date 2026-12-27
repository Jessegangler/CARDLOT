"""A statement of any bank, credit card or payment app, whatever its layout (#432).

It finds the table and says what each column is, by its heading. What it can't be sure of it asks: which column is
which, which number of 3/4/2026 is the day, and whether a plus is money that went out. Nothing here is saved, and the
file never says which account it belongs to: a person does (#145).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from enum import StrEnum
from itertools import pairwise

from ..errors import ImportRefused
from ..money import MoneyError
from .any_sheet.fields import plain_heading
from .any_sheet.files import read_sheets
from .any_sheet.tables import ROWS_TO_LOOK_FOR_HEADINGS, Row, Table, filled_rows, table_under, table_without_headings
from .any_sheet.values import day_order, is_blank, read_date, read_money, text_of

SAMPLES_SHOWN = 3


class Column(StrEnum):
    DATE = "date"
    DESCRIPTION = "description"
    AMOUNT = "amount"
    MONEY_OUT = "money_out"
    MONEY_IN = "money_in"
    DIRECTION = "direction"  # "Debit" or "Credit" beside an amount without a sign
    BALANCE = "balance"
    CHECK_NUMBER = "check_number"
    TRANSACTION_ID = "transaction_id"
    STATUS = "status"
    CURRENCY = "currency"


# The headings each one goes by, as ``plain_heading`` writes them. When a sheet has several, the first one counts: the
# day something was paid comes before the day the bank wrote it down, and what is left of a payment before all of it.
NAMES: dict[Column, tuple[str, ...]] = {
    Column.DATE: (
        *("transaction date", "trans date", "date", "date of transaction", "transaction date time", "datetime"),
        *("date time", "posting date", "post date", "posted date", "date posted", "posted", "booking date"),
        *("effective date", "value date", "completed date", "processed date", "time"),
    ),
    Column.DESCRIPTION: (
        *("description", "transaction description", "original description", "details", "transaction details"),
        *("narrative", "narration", "memo", "payee", "merchant", "merchant name", "name", "particulars", "transaction"),
        *("notes", "note", "name of sender receiver"),
    ),
    Column.AMOUNT: ("net amount", "net", "amount", "transaction amount", "billing amount"),
    Column.MONEY_OUT: (
        *("money out", "paid out", "withdrawals", "withdrawal", "withdrawal amount", "withdrawals debits", "debit"),
        *("debits", "debit amount", "amount debit", "charges", "charge", "purchases", "outflow", "spent"),
    ),
    Column.MONEY_IN: (
        *("money in", "paid in", "deposits", "deposit", "deposit amount", "deposits credits", "credit", "credits"),
        *("credit amount", "amount credit", "payments", "payments credits", "inflow", "received"),
    ),
    Column.DIRECTION: (
        *("debit credit", "credit debit", "dr cr", "cr dr", "credit or debit", "credit debit indicator"),
        *("type", "transaction type", "details"),
    ),
    Column.BALANCE: (
        "balance",
        "running balance",
        "running bal",
        "account balance",
        "balance after",
        "closing balance",
    ),
    Column.CHECK_NUMBER: ("check number", "check", "cheque number", "check or slip number"),
    Column.TRANSACTION_ID: ("transaction id", "transaction number", "fitid"),
    Column.STATUS: ("status", "transaction status", "state"),
    Column.CURRENCY: ("currency", "currency code"),
}
OUT_WORDS = {"debit", "debits", "dr", "withdrawal", "out", "money out", "charge", "purchase", "sale"}
IN_WORDS = {"credit", "credits", "cr", "deposit", "in", "money in", "payment", "return", "refund"}
# A line with one of these moved no money. A pending one comes back in a later file, often on another day.
NOT_HAPPENED = {
    *("pending", "processing", "in progress", "failed", "declined", "canceled", "cancelled", "voided", "void"),
    *("rejected", "expired"),
}
OUR_CURRENCY = {"usd", "us dollar", "us dollars", "$"}


@dataclass(frozen=True)
class Layout:
    """How one account's statements are read. Kept for the next one with the same headings."""

    columns: dict[str, str | None]  # heading -> Column, or None for one that isn't used
    day_first: bool | None = None
    plus_is_out: bool | None = None


@dataclass(frozen=True)
class Choices:
    """What a person answered on the preview."""

    columns: Mapping[int, Column | None] = field(default_factory=dict)
    day_first: bool | None = None
    plus_is_out: bool | None = None


@dataclass(frozen=True)
class ColumnFound:
    index: int
    heading: str
    column: Column | None
    samples: list[str]


@dataclass(frozen=True)
class StatementLine:
    row: int  # as the file numbers it
    line_date: date
    description: str
    amount_cents: int  # what came into the account, minus for what went out
    balance_cents: int | None
    check_number: str
    transaction_id: str


@dataclass(frozen=True)
class LeftOut:
    row: int
    reason: str
    text: str


@dataclass
class Statement:
    has_headings: bool
    columns: list[ColumnFound]
    missing: list[str] = field(default_factory=list)  # what no column was found for, in words
    asks_day_first: bool = False
    asks_plus_is_out: bool = False
    day_first: bool | None = None
    plus_is_out: bool | None = None  # None when the file has a column each, or says it in words
    lines: list[StatementLine] = field(default_factory=list)  # newest first, as ``feeds._closing_line`` counts on
    left_out: list[LeftOut] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def is_clear(self) -> bool:
        return not (self.missing or self.asks_day_first or self.asks_plus_is_out)

    @property
    def layout(self) -> Layout | None:
        if not self.has_headings:
            return None  # nothing to know the next one by
        return Layout({each.heading: each.column for each in self.columns}, self.day_first, self.plus_is_out)


@dataclass(frozen=True)
class _RawLine:
    """A row whose amounts are as the file shows them."""

    row: Row
    line_date: date
    shown_cents: int
    balance_cents: int | None


def read_statement(
    data: bytes, file_name: str, *, is_credit_card: bool, choices: Choices, last_time: Layout | None = None
) -> Statement:
    """``last_time`` is how this account's latest statement was read. It counts only for the same headings."""
    table = _find_table(data, file_name)
    if last_time is not None and (table.heading_row is None or set(last_time.columns) != set(table.headings)):
        last_time = None
    places = _match(table, choices, last_time)
    found = Statement(
        has_headings=table.heading_row is not None,
        columns=[
            ColumnFound(index, heading, places.get(index), [text_of(c) for c in table.column(index)[:SAMPLES_SHOWN]])
            for index, heading in enumerate(table.headings)
        ],
    )
    cells = _Cells(places)
    found.missing = cells.missing()
    if cells.has(Column.DATE):
        _settle_day_first(found, table.column(cells.first(Column.DATE)), choices, last_time)
    if found.missing:
        return found
    raw = _raw_lines(table, cells, found)
    _settle_signs(found, raw, cells, is_credit_card, choices, last_time)
    if not found.is_clear:
        return found
    if not raw:
        raise ImportRefused(f"{file_name} has no lines with a date and an amount. Nothing was imported.")
    found.lines = _finished(found, raw, cells, is_credit_card)
    return found


# Finding the table and its columns


def _find_table(data: bytes, file_name: str) -> Table:
    others = []
    for sheet in read_sheets(data, file_name):
        rows = filled_rows(sheet.rows)
        if sheet.hidden or not rows:
            continue
        for place, row in enumerate(rows[:ROWS_TO_LOOK_FOR_HEADINGS]):
            if _is_heading(row):
                return table_under(rows, place)
        others.append(rows)
    if not others:
        raise ImportRefused(f"{file_name} is empty. Nothing was imported.")
    # Headings in words we don't know, or none at all. The person says what each column is.
    rows = others[0]
    for place, (row, below) in enumerate(pairwise(rows[:ROWS_TO_LOOK_FOR_HEADINGS])):
        if len(row.filled) > 2 and not _has_a_value(row) and _has_a_value(below):
            return table_under(rows, place)
    return table_without_headings(rows)


def _has_a_value(row: Row) -> bool:
    return any(
        _reads_as(read_money, cell) or _reads_as(lambda text: read_date(text, False), cell) for cell in row.cells
    )


def _reads_as(read: Callable[[object], object], cell: object) -> bool:
    try:
        return read(cell) is not None
    except ValueError:
        return False


def _is_heading(row: Row) -> bool:
    names = {plain_heading(cell) for cell in row.cells if isinstance(cell, str)}
    has_money = any(names & set(NAMES[column]) for column in (Column.AMOUNT, Column.MONEY_OUT, Column.MONEY_IN))
    return has_money and bool(names & set(NAMES[Column.DATE]))


def _match(table: Table, choices: Choices, last_time: Layout | None) -> dict[int, Column]:
    """Column number -> what it is. A person's own choice wins, then what they said last time, then the headings."""
    if last_time is not None:
        found = {
            index: Column(known)
            for index, heading in enumerate(table.headings)
            if (known := last_time.columns.get(heading)) in set(Column)
        }
    else:
        found = _match_headings(table)
    for index, chosen in choices.columns.items():
        if chosen is None:
            found.pop(index, None)
            continue
        gives_way = {chosen} if chosen != Column.DESCRIPTION else set()
        if chosen == Column.AMOUNT:
            gives_way |= {Column.MONEY_OUT, Column.MONEY_IN}
        elif chosen in (Column.MONEY_OUT, Column.MONEY_IN):
            gives_way |= {Column.AMOUNT, Column.DIRECTION}
        found = {at: column for at, column in found.items() if column not in gives_way or at in choices.columns}
        found[index] = chosen
    return found


def _match_headings(table: Table) -> dict[int, Column]:
    index_of: dict[str, int] = {}
    for index, heading in enumerate(table.headings):
        index_of.setdefault(plain_heading(heading), index)
    found: dict[int, Column] = {}
    for column, names in NAMES.items():
        if column == Column.DIRECTION:
            names = tuple(name for name in names if name in index_of and _says_direction(table.column(index_of[name])))
        places = [index_of[name] for name in names if name in index_of]
        # What was bought and the note with it are often two columns. Everything else is one.
        for place in places if column == Column.DESCRIPTION else places[:1]:
            found[place] = column  # DIRECTION comes later, so "Details" that says Debit or Credit is one
    if {Column.MONEY_OUT, Column.MONEY_IN} <= set(found.values()):
        found = {at: column for at, column in found.items() if column not in (Column.AMOUNT, Column.DIRECTION)}
    elif Column.AMOUNT in found.values():
        found = {at: column for at, column in found.items() if column not in (Column.MONEY_OUT, Column.MONEY_IN)}
    return found


def _says_direction(values: Sequence[object]) -> bool:
    return bool(values) and all(plain_heading(value) in OUT_WORDS | IN_WORDS for value in values)


class _Cells:
    """The cells of a row by what they are."""

    def __init__(self, places: Mapping[int, Column]) -> None:
        self._places = {column: sorted(at for at, each in places.items() if each == column) for column in Column}

    def has(self, *columns: Column) -> bool:
        return all(self._places[column] for column in columns)

    def first(self, column: Column) -> int:
        return self._places[column][0]

    def __call__(self, row: Row, column: Column) -> object:
        return row[self.first(column)] if self.has(column) else None

    def missing(self) -> list[str]:
        has_money = self.has(Column.AMOUNT) or self.has(Column.MONEY_OUT, Column.MONEY_IN)
        needed = [("the date", self.has(Column.DATE)), ("the amount, or money out and money in", has_money)]
        return [words for words, is_there in needed if not is_there]

    def description(self, row: Row) -> str:
        parts = [text_of(row[at]) for at in self._places[Column.DESCRIPTION] if not is_blank(row[at])]
        return " · ".join(dict.fromkeys(parts)) or "No description on the statement"


# Reading the rows


def _settle_day_first(found: Statement, dates: list[object], choices: Choices, last_time: Layout | None) -> None:
    """What a person says, then what the dates themselves show, then last time. Otherwise it asks."""
    shown = day_order(dates)
    if choices.day_first is not None:
        found.day_first = choices.day_first
    elif shown in ({"day"}, {"month"}):
        found.day_first = shown == {"day"}
    elif shown and last_time is not None and last_time.day_first is not None:
        found.day_first = last_time.day_first
    else:
        found.asks_day_first = bool(shown)


def _raw_lines(table: Table, cells: _Cells, found: Statement) -> list[_RawLine]:
    # Money out is a minus in some files, and is then the same as without.
    turns = {column: -1 if _all_minus(table, cells, column) else 1 for column in (Column.MONEY_OUT, Column.MONEY_IN)}
    lines = []
    for row in table.rows:
        try:
            why_not = _moved_nothing(row, cells)
            line_date = read_date(cells(row, Column.DATE), bool(found.day_first))
            if cells.has(Column.AMOUNT):
                shown = read_money(cells(row, Column.AMOUNT))
            else:
                out, came_in = (read_money(cells(row, column)) for column in turns)
                is_blank_row = out is None and came_in is None
                shown = (
                    None
                    if is_blank_row
                    else turns[Column.MONEY_IN] * (came_in or 0) - turns[Column.MONEY_OUT] * (out or 0)
                )
        except MoneyError:
            why_not = "The amount can't be read."
        except ValueError:
            why_not = "The date can't be read."
        else:
            why_not = why_not or ("It has no date." if line_date is None else "It has no amount." if not shown else "")
        if why_not:
            found.left_out.append(LeftOut(row.number, why_not, " | ".join(text_of(row[at]) for at in row.filled)))
        else:
            lines.append(_RawLine(row, line_date, shown, _balance(cells(row, Column.BALANCE))))
    return lines


def _all_minus(table: Table, cells: _Cells, column: Column) -> bool:
    if not cells.has(column):
        return False
    amounts = []
    for value in table.column(cells.first(column)):
        try:
            amounts.append(read_money(value))
        except MoneyError:
            continue  # its row is left out, and says why
    return any(amounts) and all((amount or 0) <= 0 for amount in amounts)


def _balance(value: object) -> int | None:
    try:
        return read_money(value)
    except MoneyError:
        return None  # it only checks the lines; a line without one still counts


def _moved_nothing(row: Row, cells: _Cells) -> str:
    status = text_of(cells(row, Column.STATUS))
    if plain_heading(status) in NOT_HAPPENED:
        return f"The statement says: {status}."
    currency = text_of(cells(row, Column.CURRENCY))
    if currency and currency.casefold() not in OUR_CURRENCY:
        return f"It is in {currency}, not in dollars. Enter it by hand."
    return ""


# Which way the money went


def _settle_signs(
    found: Statement,
    raw: list[_RawLine],
    cells: _Cells,
    is_credit_card: bool,
    choices: Choices,
    last_time: Layout | None,
) -> None:
    """Says whether a plus is money that went out. A credit card is always asked the first time: some print a purchase
    with a plus and some with a minus, and nothing in the file says which."""
    if not cells.has(Column.AMOUNT) or _direction_decides(raw, cells):
        return
    by_balance = None if is_credit_card else _balance_goes_with(raw)
    if choices.plus_is_out is not None:
        found.plus_is_out = choices.plus_is_out
        if by_balance is not None and found.plus_is_out != (by_balance < 0):
            found.warnings.append("The balances on the statement say the money went the other way. Check the signs.")
    elif by_balance is not None:
        found.plus_is_out = by_balance < 0
    elif last_time is not None and last_time.plus_is_out is not None:
        found.plus_is_out = last_time.plus_is_out
    elif not is_credit_card and any(line.shown_cents < 0 for line in raw):
        found.plus_is_out = False
    else:
        found.asks_plus_is_out = bool(raw)


def _direction_decides(raw: list[_RawLine], cells: _Cells) -> bool:
    """A word on every line, and no minus that already says the same."""
    if not cells.has(Column.DIRECTION) or any(line.shown_cents < 0 for line in raw):
        return False
    return _says_direction([cells(line.row, Column.DIRECTION) for line in raw])


def _balance_goes_with(raw: list[_RawLine], signed: Sequence[int] | None = None) -> int | None:
    """1 when the running balance goes up by each amount, -1 when it goes down by it, None when it doesn't say."""
    if len(raw) < 2:
        return None
    amounts = signed or [line.shown_cents for line in raw]
    first, last = raw[0].line_date, raw[-1].line_date
    orders = [first < last] if first != last else [True, False]  # one day: either end can be the oldest
    votes: Counter[int] = Counter()
    for oldest_first in orders:
        for one, next_one in pairwise(range(len(raw))):
            earlier, later = (one, next_one) if oldest_first else (next_one, one)
            before, after = raw[earlier].balance_cents, raw[later].balance_cents
            if before is not None and after is not None and abs(after - before) == abs(amounts[later]):
                votes[1 if after - before == amounts[later] else -1] += 1
    [(best, count)] = votes.most_common(1) or [(None, 0)]
    steps = sum(line.balance_cents is not None for line in raw) - 1
    return best if count * 2 > steps and votes[1] != votes[-1] else None


def _finished(found: Statement, raw: list[_RawLine], cells: _Cells, is_credit_card: bool) -> list[StatementLine]:
    if not cells.has(Column.AMOUNT):
        signed = [line.shown_cents for line in raw]
    elif found.plus_is_out is None:
        words = [plain_heading(cells(line.row, Column.DIRECTION)) for line in raw]
        signed = [
            -line.shown_cents if word in OUT_WORDS else line.shown_cents for line, word in zip(raw, words, strict=True)
        ]
    else:
        signed = [-line.shown_cents if found.plus_is_out else line.shown_cents for line in raw]
    goes_with = _balance_goes_with(raw, signed)
    if goes_with == -1 and not is_credit_card and cells.has(Column.BALANCE) and found.plus_is_out is None:
        found.warnings.append("The balances on the statement say the money went the other way. Check the columns.")
    # A card prints what is owed. In the books that is a minus. Without proof of which it is, no balance is kept.
    turn = goes_with if is_credit_card else 1
    lines = [
        StatementLine(
            row=line.row.number,
            line_date=line.line_date,
            description=cells.description(line.row),
            amount_cents=amount,
            balance_cents=None if line.balance_cents is None or turn is None else turn * line.balance_cents,
            check_number=text_of(cells(line.row, Column.CHECK_NUMBER)),
            transaction_id=text_of(cells(line.row, Column.TRANSACTION_ID)),
        )
        for line, amount in zip(raw, signed, strict=True)
    ]
    return lines[::-1] if raw[0].line_date < raw[-1].line_date else lines
