"""The uploaded file as sheets of rows, whatever its separator or encoding."""

from __future__ import annotations

import csv
import io
import zipfile
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from ...errors import ImportRefused
from ..common import csv_rows, decode
from ..spreadsheet import is_xlsx, xlsx_sheets

MAX_SHEET_FILE_BYTES = 25 * 1024 * 1024
# An Excel file is a zip. A small one can unpack to fill the memory, so its real size is checked first.
MAX_UNPACKED_BYTES = 300 * 1024 * 1024
MAX_ROWS = 100_000
SEPARATORS = (",", ";", "\t", "|")
LINES_TO_JUDGE_BY = 50
UTF_16_MARKS = (b"\xff\xfe", b"\xfe\xff")
OLD_EXCEL_MARK = b"\xd0\xcf\x11\xe0"


@dataclass(frozen=True)
class RawSheet:
    name: str
    hidden: bool
    rows: list[list[object]]


def read_sheets(data: bytes, file_name: str) -> list[RawSheet]:
    if len(data) > MAX_SHEET_FILE_BYTES:
        raise ImportRefused(
            f"{file_name} is larger than {MAX_SHEET_FILE_BYTES // (1024 * 1024)} MB. Nothing was saved."
        )
    if data.startswith(OLD_EXCEL_MARK):
        raise ImportRefused(
            f"{file_name} is in the old Excel format, or has a password. Open it in Excel, choose Save As, pick "
            "Excel Workbook (.xlsx) without a password, and drop that file. Nothing was saved."
        )
    sheets = _excel_sheets(data, file_name) if is_xlsx(data) else [_text_sheet(data, file_name)]
    if sum(len(sheet.rows) for sheet in sheets) > MAX_ROWS:
        raise ImportRefused(
            f"{file_name} has more than {MAX_ROWS:,} rows. Split it into smaller files. Nothing was saved."
        )
    return sheets


def _excel_sheets(data: bytes, file_name: str) -> list[RawSheet]:
    try:
        unpacked = sum(info.file_size for info in zipfile.ZipFile(io.BytesIO(data)).infolist())
    except zipfile.BadZipFile as exc:
        raise ImportRefused(f"{file_name} could not be opened. Nothing was saved.") from exc
    if unpacked > MAX_UNPACKED_BYTES:
        raise ImportRefused(f"{file_name} is too large to read. Split it into smaller files. Nothing was saved.")
    return [RawSheet(name, hidden, rows) for name, hidden, rows in xlsx_sheets(data)]


def _text_sheet(data: bytes, file_name: str) -> RawSheet:
    text = data.decode("utf-16", errors="replace") if data.startswith(UTF_16_MARKS) else decode(data)
    if "\0" in text or data.startswith(b"%PDF"):
        raise ImportRefused(f"{file_name} is not a spreadsheet. Drop a CSV or Excel (.xlsx) file. Nothing was saved.")
    separator = _separator(text)
    if text[:5].casefold() == f"sep={separator}":  # a line Excel puts there for itself
        text = text.split("\n", 1)[-1]
    try:
        rows = csv_rows(text, separator)
    except csv.Error as exc:
        raise ImportRefused(f"{file_name} could not be read as a table. Nothing was saved.") from exc
    return RawSheet(Path(file_name).stem, False, rows)


def _separator(text: str) -> str:
    """The one that cuts the most lines into the same number of columns."""
    if text[:4].casefold() == "sep=" and text[4:5] in SEPARATORS:
        return text[4]
    sample = "\n".join(text.splitlines()[:LINES_TO_JUDGE_BY])

    def lines_that_agree(separator: str) -> tuple[int, int]:
        try:
            widths = Counter(len(row) for row in csv_rows(sample, separator) if len(row) > 1)
        except csv.Error:
            return 0, 0
        width, lines = max(widths.items(), key=lambda item: item[0] * item[1], default=(0, 0))
        return width * lines, lines

    return max(SEPARATORS, key=lines_that_agree)
