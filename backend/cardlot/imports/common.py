"""Shared helpers for reading CSV / Excel exports."""

from __future__ import annotations

import csv
import io
from datetime import date, datetime

from ..errors import ImportRefused
from ..money import Cents, MoneyError, to_cents

EMPTY = ("", "--", None)


def decode(data: bytes) -> str:
    """Decode bytes from a CSV export (UTF-8 with or without BOM, else Latin-1)."""
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    # latin-1 always decodes, so this is never reached.
    raise ImportRefused("The file is not readable text. Nothing was imported.")  # pragma: no cover


def csv_rows(text: str, delimiter: str = ",") -> list[list[str]]:
    return [row for row in csv.reader(io.StringIO(text), delimiter=delimiter)]


def find_header(rows: list[list[str]], first_column: str, max_scan: int = 60) -> int:
    for i, row in enumerate(rows[:max_scan]):
        if row and row[0].strip().lstrip("\ufeff") == first_column:
            return i
    return -1


def require_columns(header: list[str], needed: list[str], what: str) -> dict[str, int]:
    index = {name.strip(): i for i, name in enumerate(header)}
    missing = [c for c in needed if c not in index]
    if missing:
        raise ImportRefused(
            f"This {what} is missing columns: {', '.join(missing)}. Nothing was imported. "
            "Export the file again without changing its columns."
        )
    return index


def parse_date(
    value: object, formats: tuple[str, ...] = ("%b %d, %Y", "%m/%d/%Y", "%Y-%m-%d", "%d %b %Y")
) -> date | None:
    if value in EMPTY:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    for fmt in formats:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ImportRefused(f"'{text}' is not a date CARDLOT can read. Nothing was imported.")


def read_amount(value: object, row_number: int) -> Cents:
    """An amount in cents. One that can't be read refuses the file and says in which row it is."""
    try:
        return to_cents(value)
    except MoneyError as error:
        raise ImportRefused(f"Row {row_number}: {error}. Nothing was imported.") from error


def clean(value: object) -> str:
    if value in EMPTY:
        return ""
    return str(value).strip()
