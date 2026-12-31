"""Chart of accounts in and out: Xero-format CSV import and export, the blank import template, and the PDF (B9 B).

The CSV columns are Xero's own (*Code, *Name, *Type, *Tax Code, Description), so a chart exported from Xero
imports here and an export from here imports into Xero. Import matches accounts by code (by name for bank accounts
without a code), adds the new ones and updates the changed ones. It runs every row through the same checks as the
Add account form, except that a tax rate keeps the name it has in the file, and either imports every row or none.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from datetime import date

from fpdf import FPDF
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Account, User
from ..money import fmt
from ..permissions import Permission, require
from .chart import TAX_EXEMPT
from .chart_admin import AccountInput, account_label, create_account, ordered_accounts, update_account, ytd_by_account

CODE, NAME, TYPE, TAX_CODE, DESCRIPTION = "*Code", "*Name", "*Type", "*Tax Code", "Description"
IMPORT_COLUMNS = [CODE, NAME, TYPE, TAX_CODE, DESCRIPTION]
REQUIRED_COLUMNS = [CODE, NAME, TYPE]
YTD_COLUMN = "YTD"
FIRST_DATA_ROW = 2  # row 1 is the header, as a spreadsheet numbers it

PDF_COLUMNS = [("Code", 18), ("Name", 78), ("Type", 40), ("Tax rate", 34), ("YTD", 0)]
PDF_FONT = "Helvetica"


@dataclass
class ImportResult:
    """What an import added, updated and left alone, or why it can't run. Names are "code name" labels."""

    added: list[str] = field(default_factory=list)
    updated: list[str] = field(default_factory=list)
    unchanged: int = 0
    problems: list[str] = field(default_factory=list)
    applied: bool = False


def export_csv(session: Session, today: date) -> str:
    """Every account, active and archived, in Xero's columns plus this year's YTD."""
    ytd = ytd_by_account(session, today)
    rows = [IMPORT_COLUMNS + [YTD_COLUMN]]
    for account in ordered_accounts(session):
        rows.append(
            [
                account.code or "",
                account.name,
                account.xero_type,
                account.tax_rate,
                account.description,
                fmt(ytd.get(account.id, 0)),
            ]
        )
    return _csv_text(rows)


def import_template() -> str:
    return _csv_text([IMPORT_COLUMNS])


def import_chart(session: Session, user: User, data: bytes, apply: bool) -> ImportResult:
    """Check the file and say what it would change; with ``apply``, make the changes when no row has a problem."""
    require(user, "import a chart of accounts", Permission.SET_UP_BOOKS)
    result = ImportResult()
    rows = _read_rows(data)
    trial = session.begin_nested()
    for number, row in rows:
        try:
            _import_row(session, user, row, result)
        except BookkeepingError as error:
            result.problems.append(f"Row {number}: {error}")
    if apply and not result.problems:
        trial.commit()
        result.applied = True
    else:
        trial.rollback()
    return result


def chart_pdf(session: Session, organisation: str, today: date) -> bytes:
    """The active accounts in chart order, with YTD, as printable A4 pages."""
    ytd = ytd_by_account(session, today)
    pdf = FPDF(format="A4")
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font(PDF_FONT, "B", 16)
    pdf.cell(0, 9, "Chart of Accounts", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font(PDF_FONT, "", 10)
    pdf.cell(0, 6, f"{organisation}  ·  YTD to {today:%B %d, %Y}", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)
    _pdf_row(pdf, [title for title, _ in PDF_COLUMNS], bold=True)
    for account in ordered_accounts(session):
        if account.active:
            cells = [account.code or "", account.name, account.xero_type, account.tax_rate]
            _pdf_row(pdf, [*cells, fmt(ytd.get(account.id, 0))])
    return bytes(pdf.output())


def _import_row(session: Session, user: User, row: dict[str, str], result: ImportResult) -> None:
    data = AccountInput(
        code=row.get(CODE, "").strip() or None,
        name=row.get(NAME, "").strip(),
        xero_type=row.get(TYPE, "").strip(),
        tax_rate=row.get(TAX_CODE, "").strip() or TAX_EXEMPT,
        description=row.get(DESCRIPTION, "").strip(),
    )
    existing = _find_existing(session, data)
    if existing is None:
        result.added.append(account_label(create_account(session, user, data, any_tax_rate=True)))
        return
    data = AccountInput(**{**data.__dict__, "bank_account_number": existing.bank_account_number})
    if _same(existing, data):
        result.unchanged += 1
        return
    updated = update_account(session, user, existing.id, data, any_tax_rate=True)
    result.updated.append(account_label(updated))


def _find_existing(session: Session, data: AccountInput) -> Account | None:
    if data.code is not None:
        return session.scalars(select(Account).where(Account.code == data.code)).first()
    return session.scalars(select(Account).where(Account.code.is_(None), Account.name == data.name)).first()


def _same(account: Account, data: AccountInput) -> bool:
    return (account.name, account.xero_type, account.tax_rate, account.description) == (
        data.name,
        data.xero_type,
        data.tax_rate,
        data.description,
    )


def _read_rows(data: bytes) -> list[tuple[int, dict[str, str]]]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise BookkeepingError(
            "This file can't be read. Save it as a CSV file and pick it again. Nothing was imported."
        ) from error
    reader = csv.DictReader(io.StringIO(text))
    missing = [column for column in REQUIRED_COLUMNS if column not in (reader.fieldnames or [])]
    if missing:
        raise BookkeepingError(
            f"This is not a chart of accounts file: missing the columns {', '.join(missing)}. Nothing was imported."
        )
    rows = [(number, row) for number, row in enumerate(reader, start=FIRST_DATA_ROW) if any(row.values())]
    if not rows:
        raise BookkeepingError("The file has no accounts in it. Nothing was imported.")
    return rows


def _pdf_row(pdf: FPDF, cells: list[str], bold: bool = False) -> None:
    pdf.set_font(PDF_FONT, "B" if bold else "", 9)
    last = len(PDF_COLUMNS) - 1
    for index, ((_, width), text) in enumerate(zip(PDF_COLUMNS, cells, strict=True)):
        is_amount = index == last
        pdf.cell(
            width,
            6,
            _fit(pdf, text, width),
            border="B",
            align="R" if is_amount else "L",
            new_x="LMARGIN" if is_amount else "RIGHT",
            new_y="NEXT" if is_amount else "TOP",
        )


def _fit(pdf: FPDF, text: str, width: float) -> str:
    """Shorten text with an ellipsis so it fits its column (width 0 means the rest of the line).

    The built-in PDF fonts only have Latin-1 letters, so any other character prints as "?"."""
    text = text.encode("latin-1", "replace").decode("latin-1")
    if width == 0 or pdf.get_string_width(text) <= width - 2:
        return text
    while text and pdf.get_string_width(text + "...") > width - 2:
        text = text[:-1]
    return text + "..."


def _csv_text(rows: list[list[str]]) -> str:
    buffer = io.StringIO()
    csv.writer(buffer).writerows(rows)
    return buffer.getvalue()
