"""The totals of a pay run from the CSV or Excel file of a payroll company (#434).

Each company has its own columns, and people pick them too, so the columns are found by their headings. Nothing is
saved: the totals fill in the form, and a person looks at them first.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from ..errors import ImportRefused
from ..money import MoneyError
from .any_sheet.fields import plain_heading
from .any_sheet.files import read_sheets
from .any_sheet.values import read_date, read_money, text_of

PAID_ON, GROSS, HELD_BACK, EMPLOYER_TAX, NET = "paid_on", "gross", "held_back", "employer_tax", "net"
NAMES = {
    PAID_ON: ("check date", "pay date", "payday", "pay day", "payment date", "paid on", "date"),
    GROSS: ("gross pay", "gross earnings", "gross wages", "total gross", "gross"),
    HELD_BACK: ("total deductions", "employee taxes and deductions", "employee taxes", "taxes withheld", "withheld"),
    EMPLOYER_TAX: ("employer taxes", "employer tax", "employer payroll taxes", "company taxes", "er taxes"),
    NET: ("net pay", "net earnings", "net wages", "total net", "net", "check amount"),
}
PLAIN_NAMES = {what: [plain_heading(name) for name in names] for what, names in NAMES.items()}
ROWS_TO_LOOK_AT = 40
SUMS = {"total", "totals", "subtotal", "subtotals"}


@dataclass(frozen=True)
class PayRunTotals:
    """``paid_on`` and ``employer_tax_cents`` are None when the file doesn't have them."""

    paid_on: date | None
    gross_cents: int
    held_back_cents: int
    employer_tax_cents: int | None


def read_pay_runs(data: bytes, file_name: str) -> list[PayRunTotals]:
    """One for each payday in the file, the newest first."""
    for sheet in read_sheets(data, file_name):
        for place, row in enumerate(sheet.rows[:ROWS_TO_LOOK_AT]):
            columns = _columns(row)
            if GROSS in columns and (NET in columns or HELD_BACK in columns):
                return _add_up(sheet.rows[place + 1 :], columns, first_number=place + 2)
    raise ImportRefused(
        f"No columns called gross pay and net pay were found in {file_name}. Type the totals from the payroll "
        "company's report instead. Nothing was saved."
    )


def _columns(row: Sequence[object]) -> dict[str, int]:
    headings = [plain_heading(cell) for cell in row]
    found = {}
    for what, names in PLAIN_NAMES.items():
        name = next((name for name in names if name in headings), None)
        if name is not None:
            found[what] = headings.index(name)
    return found


def _add_up(rows: Sequence[Sequence[object]], columns: dict[str, int], first_number: int) -> list[PayRunTotals]:
    days: dict[date | None, dict[str, int]] = {}
    for number, row in enumerate(rows, start=first_number):
        if any(SUMS & set(plain_heading(cell).split()) for cell in row if isinstance(cell, str)):
            continue
        cents = {what: _money(row, place, number) for what, place in columns.items() if what != PAID_ON}
        if not any(cents.values()):
            continue
        day = _day(row, columns, number)
        sums = days.setdefault(day, dict.fromkeys(cents, 0))
        for what, amount in cents.items():
            sums[what] += amount
    if not days:
        raise ImportRefused("The file has no pay in it. Nothing was saved.")
    return [_totals(day, days[day]) for day in sorted(days, key=lambda day: day or date.min, reverse=True)]


def _totals(day: date | None, sums: dict[str, int]) -> PayRunTotals:
    # The net pay says it best: there can be more columns with something held back than we know.
    held_back = sums[GROSS] - sums[NET] if NET in sums else sums[HELD_BACK]
    return PayRunTotals(day, sums[GROSS], held_back, sums.get(EMPLOYER_TAX))


def _money(row: Sequence[object], place: int, number: int) -> int:
    try:
        return read_money(row[place] if place < len(row) else None) or 0
    except MoneyError as problem:
        raise ImportRefused(
            f"Row {number} has '{text_of(row[place])}' where an amount belongs. Nothing was saved."
        ) from problem


def _day(row: Sequence[object], columns: dict[str, int], number: int) -> date | None:
    place = columns.get(PAID_ON)
    if place is None:
        return None
    try:
        day = read_date(row[place], day_first=False) if place < len(row) else None
    except ValueError:
        day = None
    if day is None:
        raise ImportRefused(f"Row {number} has pay without a date. Nothing was saved.")
    return day
