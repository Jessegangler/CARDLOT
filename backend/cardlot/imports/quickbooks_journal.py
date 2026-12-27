"""QuickBooks' Journal report, Online or Desktop: every past entry with its debits and credits (#432, part 3).

Nobody has confirmed the exact rows of these files, so columns are found by their headings and never by their place.
Online repeats nothing below an entry's first row and ends each entry with a row of totals; Desktop numbers the entries
("Trans #"). Both ways, or a mix, are read. Each entry has to balance and each total has to fit, or the file is refused.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

from ..errors import ImportRefused
from ..money import Cents, dollars
from .any_sheet.files import RawSheet, read_sheets
from .any_sheet.values import day_order, is_blank, read_date, read_money, text_of
from .balance_list import TOTAL_ROW, plain_names

NOTHING_SAVED = "Nothing was saved."
ROWS_TO_LOOK_FOR_HEADINGS = 40
HOW_TO_EXPORT = (
    "In QuickBooks, export the report called Journal to Excel, with its columns Date, Account, Debit and Credit."
)

HEADINGS = {
    "day": ("date", "transaction date"),
    "account": ("account full name", "full name", "account", "account name", "distribution account"),
    "account_number": ("account number", "account no", "acct no"),
    "account_type": ("account type",),
    "debit": ("debit",),
    "credit": ("credit",),
    "entry_number": ("trans", "trans no", "transaction id", "transaction number"),
    "kind": ("transaction type", "type"),
    "document": ("num", "no", "number", "doc num"),
    "name": ("name",),
    "memo": ("memo description", "memo", "description", "line description"),
}
REQUIRED = ("day", "account", "debit", "credit")


@dataclass(frozen=True)
class QuickBooksLine:
    account: str  # as the file has it: "Expenses:Rent"
    debit_cents: Cents
    credit_cents: Cents
    memo: str


@dataclass
class QuickBooksEntry:
    row: int
    day: date
    entry_number: str
    kind: str  # "Invoice", "Check", "Journal Entry"
    document: str
    name: str
    lines: list[QuickBooksLine] = field(default_factory=list)


@dataclass
class QuickBooksAccount:
    """One account of the file. ``amount_cents`` is all its debits minus all its credits."""

    row: int  # where it first shows up
    full_name: str
    number: str
    name: str
    type_name: str
    amount_cents: Cents = 0


@dataclass(frozen=True)
class QuickBooksJournal:
    entries: list[QuickBooksEntry]
    accounts: list[QuickBooksAccount]

    @property
    def first_day(self) -> date:
        return min(entry.day for entry in self.entries)

    @property
    def last_day(self) -> date:
        return max(entry.day for entry in self.entries)


def read(data: bytes, file_name: str) -> QuickBooksJournal:
    for sheet in read_sheets(data, file_name):
        columns = None if sheet.hidden else _find_columns(sheet)
        if columns:
            return _Reader(sheet, *columns, file_name).read()
    raise ImportRefused(f"{file_name} is not a Journal report. {HOW_TO_EXPORT} {NOTHING_SAVED}")


def _find_columns(sheet: RawSheet) -> tuple[int, dict[str, int]] | None:
    for index, row in enumerate(sheet.rows[:ROWS_TO_LOOK_FOR_HEADINGS]):
        # "Account #" is the number of an account, and "Account" its name.
        headings = [_heading(cell) for cell in row]
        columns: dict[str, int] = {}
        for what, names in HEADINGS.items():
            place = next((headings.index(name) for name in names if name in headings), None)
            if place is not None and place not in columns.values():
                columns[what] = place
        if all(what in columns for what in REQUIRED):
            return index, columns
    return None


def _heading(cell: object) -> str:
    if not isinstance(cell, str):
        return ""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", cell.casefold().replace("#", " no ")).split())


class _Reader:
    def __init__(self, sheet: RawSheet, heading_row: int, columns: dict[str, int], file_name: str):
        self.rows = list(enumerate(sheet.rows[heading_row + 1 :], start=heading_row + 2))
        self.columns = columns
        self.file_name = file_name
        self.entries: list[QuickBooksEntry] = []
        self.accounts: dict[str, QuickBooksAccount] = {}
        self.current: QuickBooksEntry | None = None  # None once a row of totals closed it
        self.last_had_day = False
        self.entry_totals = (0, 0)  # the two columns as the file has them, since the last row of totals
        self.file_totals = (0, 0)
        self.day_first = self._day_first()

    def read(self) -> QuickBooksJournal:
        for number, cells in self.rows:
            if all(is_blank(cell) for cell in cells):
                continue
            debit, credit = self._money(cells, number)
            account = self._text(cells, "account")
            if self._is_total(cells, account):
                self._check_total(number, debit, credit)
            elif account:
                self._add_line(cells, number, account, debit or 0, credit or 0)
            elif self._has_day(cells):
                self._start_or_go_on(cells, number)  # an entry's own row, with its lines under it
        for entry in self.entries:
            self._require_balance(entry)
        entries = [entry for entry in self.entries if entry.lines]  # a voided one has only zeros
        if not entries:
            raise ImportRefused(f"{self.file_name} has no entries. {NOTHING_SAVED}")
        accounts = list(self.accounts.values())
        for account, (number, name) in zip(accounts, plain_names(list(self.accounts)), strict=True):
            account.number, account.name = account.number or number, name
        return QuickBooksJournal(entries, accounts)

    def _day_first(self) -> bool:
        """QuickBooks is American, so 3/4 is March 4 unless another date in the file can't be."""
        order = day_order(self._cell(cells, "day") for _, cells in self.rows)
        if {"day", "month"} <= order:
            raise self._refused("its dates are written in two ways, so CARDLOT can't tell the day from the month")
        return "day" in order

    def _add_line(self, cells: list[object], number: int, account: str, debit: Cents, credit: Cents) -> None:
        self._start_or_go_on(cells, number)
        self.entry_totals = (self.entry_totals[0] + debit, self.entry_totals[1] + credit)
        self.file_totals = (self.file_totals[0] + debit, self.file_totals[1] + credit)
        amount = debit - credit  # a minus in one column belongs in the other
        if not amount:
            return
        self.current.lines.append(
            QuickBooksLine(account, max(amount, 0), max(-amount, 0), self._text(cells, "memo") or self.current.name)
        )
        known = self.accounts.setdefault(
            account,
            QuickBooksAccount(
                number, account, self._text(cells, "account_number"), account, self._text(cells, "account_type")
            ),
        )
        known.amount_cents += amount

    def _start_or_go_on(self, cells: list[object], number: int) -> None:
        """An entry starts after a row of totals, at a new entry number, at a date below rows without one, or where
        the date, type or number is another."""
        written_day = self._text(cells, "day")
        entry_number, kind, document = (self._text(cells, what) for what in ("entry_number", "kind", "document"))
        now = self.current
        goes_on = now is not None and (
            not (written_day or entry_number)
            or (entry_number and entry_number == now.entry_number)
            or (
                not entry_number
                and self.last_had_day
                and (self._day(cells, number), kind, document) == (now.day, now.kind, now.document)
            )
        )
        self.last_had_day = bool(written_day)
        if goes_on:
            return
        if not written_day:
            raise self._refused(f"row {number} belongs to no date")
        self.current = QuickBooksEntry(
            number, self._day(cells, number), entry_number, kind, document, self._text(cells, "name")
        )
        self.entries.append(self.current)

    def _is_total(self, cells: list[object], account: str) -> bool:
        if self._text(cells, "day"):
            return False
        first = next((text_of(cell) for cell in cells if not is_blank(cell)), "")
        if account:
            # An account can be called "Total Wine card", so only the word alone, or a label before it, is a total.
            return bool(TOTAL_ROW.fullmatch(account)) or (first != account and bool(TOTAL_ROW.match(first)))
        return any(not is_blank(self._cell(cells, side)) for side in ("debit", "credit"))

    def _check_total(self, number: int, debit: Cents | None, credit: Cents | None) -> None:
        """Totals close an entry; the ones after the last entry are of the whole file."""
        said = (debit or 0, credit or 0)
        if said not in (self.entry_totals, self.file_totals):
            raise self._refused(
                f"row {number} has {dollars(said[0])} and {dollars(said[1])} without an account, and the lines above "
                f"it add up to {dollars(self.entry_totals[0])} and {dollars(self.entry_totals[1])}"
            )
        self.current = None
        self.entry_totals = (0, 0)

    def _require_balance(self, entry: QuickBooksEntry) -> None:
        apart = sum(line.debit_cents - line.credit_cents for line in entry.lines)
        if apart:
            raise self._refused(
                f"the entry of {entry.day:%b} {entry.day.day}, {entry.day.year}, in row {entry.row} does not balance: "
                f"its two sides are {dollars(abs(apart))} apart"
            )

    def _has_day(self, cells: list[object]) -> bool:
        try:
            return read_date(self._cell(cells, "day"), self.day_first) is not None
        except ValueError:
            return False  # the line under the report that says when it was made

    def _money(self, cells: list[object], number: int) -> tuple[Cents | None, Cents | None]:
        amounts = []
        for side in ("debit", "credit"):
            cell = self._cell(cells, side)
            try:
                amounts.append(read_money(cell))
            except ValueError as exc:
                raise self._refused(f"'{text_of(cell)}' in row {number} is not an amount") from exc
        return amounts[0], amounts[1]

    def _day(self, cells: list[object], number: int) -> date:
        cell = self._cell(cells, "day")
        try:
            day = read_date(cell, self.day_first)
        except ValueError as exc:
            raise self._refused(f"'{text_of(cell)}' in row {number} is not a date") from exc
        return day or self.current.day

    def _cell(self, cells: list[object], what: str) -> object:
        place = self.columns.get(what)
        return cells[place] if place is not None and place < len(cells) else None

    def _text(self, cells: list[object], what: str) -> str:
        cell = self._cell(cells, what)
        return "" if is_blank(cell) else text_of(cell)

    def _refused(self, why: str) -> ImportRefused:
        return ImportRefused(f"{self.file_name}: {why}. {NOTHING_SAVED}")
