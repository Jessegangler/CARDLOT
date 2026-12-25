"""Read an Excel (.xlsx) file as rows of plain values, like csv_rows does for CSV."""

from __future__ import annotations

import io
import zipfile

from openpyxl import Workbook, load_workbook

from ..errors import ImportRefused

ZIP_MAGIC = b"PK\x03\x04"


def is_xlsx(data: bytes) -> bool:
    return data.startswith(ZIP_MAGIC)


def xlsx_rows(data: bytes) -> list[list[object]]:
    """Every row of the first sheet; formulas are read as their saved values."""
    sheet = _open(data).worksheets[0]
    return [list(row) for row in sheet.iter_rows(values_only=True)]


def xlsx_sheets(data: bytes) -> list[tuple[str, bool, list[list[object]]]]:
    """Every sheet: its name, whether it is hidden, and its rows."""
    sheets = []
    for sheet in _open(data).worksheets:
        sheet.reset_dimensions()  # some programs save a wrong size, and then only that part would be read
        rows = [list(row) for row in sheet.iter_rows(values_only=True)]
        sheets.append((sheet.title, sheet.sheet_state != "visible", rows))
    return sheets


def _open(data: bytes) -> Workbook:
    try:
        return load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except (zipfile.BadZipFile, KeyError, ValueError, OSError) as exc:
        raise ImportRefused("The Excel file could not be opened. Nothing was imported.") from exc
