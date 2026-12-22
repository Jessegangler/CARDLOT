"""Any report as a file to keep, print or send: PDF, Excel or CSV. The report is first laid out as a ``Grid``."""

from __future__ import annotations

import csv
import enum
import io
from collections.abc import Sequence
from dataclasses import dataclass, field

from fpdf import FPDF
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter

from ..config import ORGANISATION_NAME
from ..money import fmt
from .reports import TransactionRow
from .statements import RowKind, Statement, StatementKey

Table = list[list[str]]

PDF_FONT = "Helvetica"
PDF_MARGIN_MM = 12
PDF_ROW_MM = 5.5
# A page this wide or wider in weights is turned on its side.
LANDSCAPE_FROM_WEIGHT = 130
EXCEL_MONEY = "#,##0.00;(#,##0.00)"
EXCEL_WIDTH_PER_WEIGHT = 0.9
INDENT = "    "


class FileFormat(enum.StrEnum):
    CSV = "csv"
    XLSX = "xlsx"
    PDF = "pdf"


MEDIA_TYPES = {
    FileFormat.CSV: "text/csv",
    FileFormat.XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    FileFormat.PDF: "application/pdf",
}


@dataclass(frozen=True)
class GridColumn:
    """``weight`` is how wide the column is beside the others. An ``is_money`` column holds whole cents."""

    title: str
    weight: int
    is_money: bool = False


@dataclass(frozen=True)
class GridRow:
    cells: tuple[str | int | None, ...]
    bold: bool = False


@dataclass
class Grid:
    title: str
    period: str
    columns: list[GridColumn]
    rows: list[GridRow] = field(default_factory=list)


def statement_grid(statement: Statement) -> Grid:
    """Profit and Loss, Balance Sheet or Trial Balance. Only the Trial Balance has the account type."""
    with_type = statement.key == StatementKey.TRIAL_BALANCE
    columns = [GridColumn("Code", 10), GridColumn("Account", 48)]
    if with_type:
        columns.append(GridColumn("Account type", 24))
    columns += [GridColumn(column.label, max(16, len(column.label)), is_money=True) for column in statement.columns]
    grid = Grid(statement.title, statement.period, columns)
    for row in statement.rows:
        amounts = row.amounts or (None,) * len(statement.columns)
        text = [row.code or "", INDENT * row.level + row.label, *([row.account_type] if with_type else [])]
        grid.rows.append(GridRow((*text, *amounts), bold=row.kind != RowKind.ACCOUNT))
    return grid


def transactions_grid(account_name: str, period: str, rows: Sequence[TransactionRow]) -> Grid:
    columns = [
        GridColumn("Date", 12),
        GridColumn("Reference", 40),
        GridColumn("Description", 40),
        GridColumn("Debit", 14, is_money=True),
        GridColumn("Credit", 14, is_money=True),
        GridColumn("Running balance", 16, is_money=True),
    ]
    grid = Grid(f"Account Transactions: {account_name}", period, columns)
    for row in rows:
        amounts = (row.debit_cents or None, row.credit_cents or None, row.running_balance_cents)
        grid.rows.append(GridRow((row.entry_date.isoformat(), row.reference, row.description, *amounts)))
    return grid


def write(grid: Grid, file_format: FileFormat) -> bytes:
    return _WRITERS[file_format](grid)


def csv_text(table: Sequence[Sequence[str]]) -> str:
    buffer = io.StringIO()
    csv.writer(buffer).writerows(table)
    return buffer.getvalue()


def grid_table(grid: Grid) -> Table:
    """The grid as plain text cells, as the CSV has them."""
    header = [[ORGANISATION_NAME], [grid.title], [grid.period], [column.title for column in grid.columns]]
    return header + [[cell.strip() if isinstance(cell, str) else fmt(cell) for cell in row.cells] for row in grid.rows]


def _csv(grid: Grid) -> bytes:
    return csv_text(grid_table(grid)).encode()


def _xlsx(grid: Grid) -> bytes:
    """Amounts are real numbers, so the accountant can add them up."""
    book = Workbook()
    sheet = book.active
    sheet.title = grid.title[:31]  # Excel's limit
    for text, size in ((grid.title, 14), (ORGANISATION_NAME, 11), (grid.period, 11)):
        sheet.append([text])
        sheet.cell(sheet.max_row, 1).font = Font(bold=True, size=size)
    sheet.append([])
    sheet.append([column.title for column in grid.columns])
    header_row = sheet.max_row
    for index, column in enumerate(grid.columns, start=1):
        cell = sheet.cell(header_row, index)
        cell.font = Font(bold=True)
        cell.alignment = Alignment(horizontal="right" if column.is_money else "left", wrap_text=True)
        sheet.column_dimensions[get_column_letter(index)].width = max(12, column.weight * EXCEL_WIDTH_PER_WEIGHT)
    sheet.freeze_panes = sheet.cell(header_row + 1, 1)
    for number, row in enumerate(grid.rows, start=header_row + 1):
        for index, value in enumerate(row.cells, start=1):
            if value is None or value == "":
                continue
            cell = sheet.cell(number, index)
            if isinstance(value, int):
                cell.value = value / 100
                cell.number_format = EXCEL_MONEY
            else:
                cell.value = value.strip()
                cell.data_type = "s"  # a description that starts with "=" is text, not a formula
                cell.alignment = Alignment(indent=(len(value) - len(value.lstrip())) // len(INDENT))
            cell.font = Font(bold=row.bold)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


class _ReportPdf(FPDF):
    """Repeats the column titles and the page number on every page."""

    def __init__(self, grid: Grid) -> None:
        wide = sum(column.weight for column in grid.columns) >= LANDSCAPE_FROM_WEIGHT
        super().__init__(orientation="L" if wide else "P", format="Letter")
        self.grid = grid
        self.set_margin(PDF_MARGIN_MM)
        self.set_auto_page_break(auto=True, margin=PDF_MARGIN_MM + PDF_ROW_MM)
        total = sum(column.weight for column in grid.columns)
        self.widths = [column.weight * self.epw / total for column in grid.columns]
        self.add_page()

    def header(self) -> None:
        if self.page_no() == 1:
            for text, size in ((self.grid.title, 16), (ORGANISATION_NAME, 11), (self.grid.period, 10)):
                self.set_font(PDF_FONT, "B" if size == 16 else "", size)
                self.cell(0, size / 2, text, align="C", new_x="LMARGIN", new_y="NEXT")
            self.ln(4)
        self.row(GridRow(tuple(column.title for column in self.grid.columns), bold=True))

    def footer(self) -> None:
        self.set_y(-PDF_MARGIN_MM)
        self.set_font(PDF_FONT, "", 8)
        self.cell(0, 5, f"{self.grid.title}, {self.grid.period}")
        self.set_x(self.l_margin)
        self.cell(0, 5, f"Page {self.page_no()}", align="R")

    def row(self, row: GridRow) -> None:
        self.set_font(PDF_FONT, "B" if row.bold else "", 8.5)
        for column, width, value in zip(self.grid.columns, self.widths, row.cells, strict=True):
            self.cell(
                width, PDF_ROW_MM, self._fit(_text(value), width), border="B", align="R" if column.is_money else ""
            )
        self.ln(PDF_ROW_MM)

    def _fit(self, text: str, width: float) -> str:
        """Cut to the column. The built-in fonts only have Latin-1 letters: any other prints as "?"."""
        text = text.encode("latin-1", "replace").decode("latin-1")
        if self.get_string_width(text) <= width - 2:
            return text
        while text and self.get_string_width(text + "...") > width - 2:
            text = text[:-1]
        return text + "..."


def _pdf(grid: Grid) -> bytes:
    pdf = _ReportPdf(grid)
    for row in grid.rows:
        pdf.row(row)
    return bytes(pdf.output())


def _text(value: str | int | None) -> str:
    """Amounts below zero are in brackets, as accountants write them."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    return f"({fmt(-value)})" if value < 0 else fmt(value)


_WRITERS = {FileFormat.CSV: _csv, FileFormat.XLSX: _xlsx, FileFormat.PDF: _pdf}
