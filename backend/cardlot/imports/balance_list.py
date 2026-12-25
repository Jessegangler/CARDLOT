"""A list of accounts and what is in each, from any program or spreadsheet: a trial balance, for one (#589).

QuickBooks, Xero and Wave each lay it out their own way and change it at times, so columns are found by their headings
and never by their place. What is unclear is left for the person to settle; what can't be read stops the file.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, datetime

from ..errors import ImportRefused
from ..money import Cents, dollars
from .any_sheet.files import RawSheet, read_sheets
from .any_sheet.values import is_blank, read_date, read_money, text_of

NOTHING_SAVED = "Nothing was saved."
ROWS_TO_LOOK_FOR_HEADINGS = 40
FEWEST_ROWS = 2  # one balance can't be a whole business

NUMBER_HEADINGS = ("account number", "account no", "account code", "acct no", "number", "code", "no")
NAME_HEADINGS = ("account name", "account", "full name", "name", "account description", "description", "item", "what")
TYPE_HEADINGS = ("account type", "type")
# Xero's report for one month has the month and the whole year so far side by side: the second is the balance.
DEBIT_HEADINGS = ("ytd debit", "debit", "debits", "dr")
CREDIT_HEADINGS = ("ytd credit", "credit", "credits", "cr")
BALANCE_HEADINGS = ("ending balance", "closing balance", "current balance", "balance total", "balance", "amount")
DATE_HEADINGS = {"date", "transaction date", "posting date", "posted", "day"}
MOVEMENT_HEADINGS = {"in", "out", "money in", "money out", "paid in", "paid out", "deposit", "withdrawal", "income"}
MOVEMENT_HEADINGS |= {"spent", "received", *DEBIT_HEADINGS, *CREDIT_HEADINGS, *BALANCE_HEADINGS}

# A row that only names the kind of the accounts under it.
SECTIONS = {
    "asset", "assets", "bank", "current asset", "current assets", "fixed asset", "fixed assets", "liability",
    "liabilities", "current liability", "current liabilities", "equity", "revenue", "income", "other income",
    "less cost of sales", "cost of goods sold", "expense", "expenses", "less operating expenses", "operating expenses",
}  # fmt: skip
TOTAL_ROW = re.compile(r"(grand |sub)?totals?\b", re.IGNORECASE)
# QuickBooks puts a dot between an account's number and its name.
NUMBER_AND_DOT = re.compile(r"(\d{2,8}(?:[.-]\d+)?)\s*[·•]\s*(\S.*)")
NUMBER_IN_FRONT = re.compile(r"(\d{3,8})(?:\s*[-–:]\s*|\s+)(\S.*)")
ON_A_DAY = re.compile(r"^.*\b(?:as of|as at)\b\s*", re.IGNORECASE)
RANGE = re.compile(r"\s+(?:-|–|to|through)\s+", re.IGNORECASE)


@dataclass(frozen=True)
class BalanceRow:
    """``amount_cents`` is debits minus credits when ``side_known``. If not, it is as the file has it: money in the
    bank and money owed are both plain numbers, and the kind of account says which is which."""

    row: int
    number: str
    name: str
    type_name: str  # their word for the kind of account, or ""
    amount_cents: Cents
    side_known: bool


@dataclass(frozen=True)
class BalanceList:
    rows: list[BalanceRow]
    as_of: date | None
    warnings: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class _Columns:
    heading_row: int  # -1 when the sheet has no headings
    number: int | None = None
    name: int | None = None
    type_name: int | None = None
    debit: int | None = None
    credit: int | None = None
    balance: int | None = None

    @property
    def first_amount(self) -> int:
        return min(column for column in (self.debit, self.credit, self.balance) if column is not None)


def read(data: bytes, file_name: str) -> BalanceList:
    found = []
    for sheet in read_sheets(data, file_name):
        if sheet.hidden:
            continue
        columns = _find_columns(sheet, file_name)
        if columns is not None:
            balances = _read_sheet(sheet, columns, file_name)
            if len(balances.rows) >= FEWEST_ROWS:
                found.append((sheet.name, balances))
    if not found:
        raise ImportRefused(
            f"{file_name} has no list of accounts with a balance next to each. In QuickBooks, Xero or Wave, export the "
            f"report called Trial Balance. {NOTHING_SAVED}"
        )
    if len(found) > 1:
        names = ", ".join(name for name, _ in found)
        raise ImportRefused(
            f"{file_name} has balances on more than one sheet: {names}. Save the right one as its own file. "
            f"{NOTHING_SAVED}"
        )
    return found[0][1]


def _heading(cell: object) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", cell.casefold()).split()) if isinstance(cell, str) else ""


def _find_columns(sheet: RawSheet, file_name: str) -> _Columns | None:
    for index, row in enumerate(sheet.rows[:ROWS_TO_LOOK_FOR_HEADINGS]):
        headings = [_heading(cell) for cell in row]
        if DATE_HEADINGS & set(headings) and MOVEMENT_HEADINGS & set(headings):
            raise _is_a_list_of_transactions(file_name)
        debit, credit = _place(headings, DEBIT_HEADINGS), _place(headings, CREDIT_HEADINGS)
        described = {
            "number": _place(headings, NUMBER_HEADINGS),
            "name": _place(headings, NAME_HEADINGS),
            "type_name": _place(headings, TYPE_HEADINGS),
        }
        if debit is not None and credit is not None:
            if headings.count(headings[debit]) > 1:
                raise ImportRefused(
                    f"{file_name} has balances for more than one day or period next to each other. Export it again for "
                    f"one day, without a comparison. {NOTHING_SAVED}"
                )
            return _Columns(index, debit=debit, credit=credit, **described)
        balance = _place(headings, BALANCE_HEADINGS)
        if balance is not None and any(place is not None for place in described.values()):
            return _Columns(index, balance=balance, **described)
    return _without_headings(sheet, file_name)


def _place(headings: list[str], names: tuple[str, ...]) -> int | None:
    return next((headings.index(name) for name in names if name in headings), None)


def _without_headings(sheet: RawSheet, file_name: str) -> _Columns | None:
    """Two columns somebody typed: a name, and a number in the same column of most rows."""
    amounts: Counter[int] = Counter()
    dated = 0
    filled = [row for row in sheet.rows if sum(not is_blank(cell) for cell in row) > 1]
    for row in filled:
        dated += _is_date(next(cell for cell in row if not is_blank(cell)))
        amounts.update(place for place, cell in enumerate(row) if place and _is_money(cell))
    if dated >= FEWEST_ROWS and dated * 2 > len(filled):
        raise _is_a_list_of_transactions(file_name)
    if not amounts:
        return None
    column, times = amounts.most_common(1)[0]
    # More than one column of numbers: nothing says which one is the balance.
    if times < FEWEST_ROWS or times * 2 <= len(filled) or len(amounts) > 1:
        return None
    return _Columns(-1, balance=column)


def _is_a_list_of_transactions(file_name: str) -> ImportRefused:
    return ImportRefused(
        f"{file_name} is a list of what came in and went out, day by day. It doesn't say what you had on one day. "
        'Export the report called Trial Balance instead, or choose "I have no books yet" and type what you had. '
        f"{NOTHING_SAVED}"
    )


def _is_date(cell: object) -> bool:
    if isinstance(cell, date):
        return True
    try:
        return isinstance(cell, str) and read_date(cell, day_first=False) is not None
    except ValueError:
        return False


def _is_money(cell: object) -> bool:
    try:
        return not isinstance(cell, date) and read_money(cell) is not None
    except ValueError:
        return False


def _read_sheet(sheet: RawSheet, columns: _Columns, file_name: str) -> BalanceList:
    rows: list[BalanceRow] = []
    section = ""
    said_total: Cents | None = None
    left_out: list[str] = []
    for number, cells in enumerate(sheet.rows[columns.heading_row + 1 :], start=columns.heading_row + 2):
        if all(is_blank(cell) for cell in cells):
            continue
        name = _name(cells, columns)
        debit, credit = _amounts(cells, columns, number, file_name)
        if debit is None and credit is None:
            section = name if _heading(name) in SECTIONS else section
            continue
        amount = (debit or 0) - (credit or 0)
        if TOTAL_ROW.match(name):
            said_total = debit
            # "Total Wine card" could be an account. Only a bare "Total" can't be one.
            if amount and _heading(name) not in ("total", "totals", "grand total"):
                left_out.append(f"Row {number}, {name}, {dollars(amount)}, looks like a total and was left out.")
            continue
        if not name:
            # A total QuickBooks or a person left without a word. Real money without a name must not vanish.
            if amount and columns.balance is None:
                raise ImportRefused(f"{file_name}, row {number}: an amount without an account. {NOTHING_SAVED}")
            if amount:
                left_out.append(f"Row {number}, {dollars(amount)}, has no name and was left out.")
            continue
        if amount:
            own_type = text_of(_cell(cells, columns.type_name))
            own_number = text_of(_cell(cells, columns.number))
            rows.append(BalanceRow(number, own_number, name, own_type or section, amount, columns.balance is None))
    if columns.balance is not None and sum(row.amount_cents for row in rows) == 0:
        rows = [replace(row, side_known=True) for row in rows]  # credits are written as minus
    return BalanceList(
        rows=list(_with_plain_names(rows)),
        as_of=_day_in_titles(sheet.rows[: columns.heading_row + 1]),
        warnings=left_out + (_total_warning(rows, said_total) if columns.debit is not None else []),
    )


def _cell(cells: list[object], place: int | None) -> object:
    return cells[place] if place is not None and place < len(cells) else None


def _name(cells: list[object], columns: _Columns) -> str:
    named = text_of(_cell(cells, columns.name))
    if named:
        return named
    # QuickBooks Desktop has no heading over the names, and moves each level of accounts one column to the right.
    others = (columns.number, columns.type_name)
    left = [cell for place, cell in enumerate(cells[: columns.first_amount]) if place not in others]
    return next((text_of(cell) for cell in reversed(left) if not is_blank(cell)), "")


def _amounts(cells: list[object], columns: _Columns, number: int, file_name: str) -> tuple[Cents | None, Cents | None]:
    """The debit and the credit. A single column of balances is given as the debit."""
    amounts = []
    for place in (columns.balance if columns.debit is None else columns.debit, columns.credit):
        cell = _cell(cells, place)
        try:
            amounts.append(read_money(cell))
        except ValueError as exc:
            if _heading(cell) in MOVEMENT_HEADINGS | {"ytd debit", "ytd credit"}:
                return None, None  # the headings again, at the top of a printed page
            raise ImportRefused(
                f"{file_name}, row {number}: '{text_of(cell)}' is not an amount. {NOTHING_SAVED}"
            ) from exc
    return amounts[0], amounts[1]


def _with_plain_names(rows: list[BalanceRow]) -> Iterator[BalanceRow]:
    for row, (number, name) in zip(rows, plain_names([row.name for row in rows]), strict=True):
        yield replace(row, number=row.number or number, name=name)


def plain_names(names: Sequence[str]) -> list[tuple[str, str]]:
    """Each account's number and name: the number taken off the front of the name, and "Expenses:Rent" as "Rent" where
    only one account ends so."""
    in_front = sum(bool(NUMBER_IN_FRONT.fullmatch(_last_level(name))) for name in names)
    numbered = in_front * 2 > len(names)
    split = []
    for name in names:
        last = _last_level(name)
        found = NUMBER_AND_DOT.fullmatch(last) or (NUMBER_IN_FRONT.fullmatch(last) if numbered else None)
        split.append((found.group(1), found.group(2)) if found else ("", last))
    times = Counter(name.casefold() for _, name in split)
    return [
        (number, name if times[name.casefold()] == 1 else whole)
        for whole, (number, name) in zip(names, split, strict=True)
    ]


def _last_level(name: str) -> str:
    return name.rsplit(":", 1)[-1].strip() or name


def _day_in_titles(rows: list[list[object]]) -> date | None:
    for row in rows:
        for cell in row:
            if isinstance(cell, datetime):
                return cell.date()
            text = RANGE.split(ON_A_DAY.sub("", text_of(cell)))[-1]
            try:
                day = read_date(text, day_first=False)
            except ValueError:
                continue
            if day is not None:
                return day
    return None


def _total_warning(rows: list[BalanceRow], said_total: Cents | None) -> list[str]:
    debits = sum(max(row.amount_cents, 0) for row in rows)
    if said_total is None or said_total == debits:
        return []
    return [
        f"The file's own total is {dollars(said_total)}, but the debits CARDLOT read add up to {dollars(debits)}. "
        "Check the accounts below against your file."
    ]
