"""Read anyone's inventory sheet and say how CARDLOT understands it (#433). Nothing is saved, kept or logged.

POST /api/inventory/import-previews   multipart ``file`` (CSV or .xlsx), and optionally:
    ``sheets``       JSON list of the sheet names to read; without it, every sheet that looks like an inventory
    ``corrections``  JSON list of {sheet, column, field}: a person's own choices. ``field`` null keeps the column as an
                     extra field on each card, and "leave_out" skips it
    ``day_first``    true when 3/4/2026 is April 3
"""

from __future__ import annotations

from collections import defaultdict
from typing import Annotated

from fastapi import APIRouter, Form, UploadFile
from pydantic import BaseModel, TypeAdapter

from ..deps import CurrentUser
from ..errors import BookkeepingError
from ..imports.any_sheet import preview as reader
from ..imports.any_sheet.drafts import CardDraft, ProblemRow, fill_in_from_title
from ..imports.any_sheet.fields import FIELDS
from ..imports.any_sheet.files import MAX_SHEET_FILE_BYTES
from ..imports.any_sheet.matching import ColumnMatch
from ..models import CardStatus
from ..services.ledger import require_writer

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

CARDS_SHOWN = 50
PROBLEMS_SHOWN = 200


class CorrectionIn(BaseModel):
    sheet: str
    column: int
    field: str | None


class FieldOut(BaseModel):
    key: str
    label: str


class SheetOut(BaseModel):
    name: str
    kind: reader.SheetKind
    is_read: bool
    reason: str
    recognised_as: str | None
    heading_row: int | None
    rows_skipped: list[int]
    cards: int
    columns: list[ColumnMatch]
    warnings: list[str]


class TotalsOut(BaseModel):
    cards: int
    rows: int
    cost_cents: int
    purchase_fees_cents: int
    sold: int
    listed: int
    problem_rows: int


class PreviewOut(BaseModel):
    file_name: str
    fields: list[FieldOut]
    sheets: list[SheetOut]
    totals: TotalsOut
    cards: list[CardDraft]
    more_cards: int
    problems: list[ProblemRow]
    more_problems: int
    warnings: list[str]


SHEET_NAMES = TypeAdapter(list[str])
CORRECTIONS = TypeAdapter(list[CorrectionIn])


@router.post("/import-previews")
def preview_import(
    file: UploadFile,
    user: CurrentUser,
    sheets: Annotated[str | None, Form()] = None,
    corrections: Annotated[str | None, Form()] = None,
    day_first: Annotated[bool | None, Form()] = None,
) -> PreviewOut:
    """Not ``async``: reading 10,000 rows takes seconds, and the other screens must not wait for it."""
    require_writer(user, "bring in an inventory")
    try:
        chosen = SHEET_NAMES.validate_json(sheets) if sheets else None
        changes = CORRECTIONS.validate_json(corrections) if corrections else []
    except ValueError as problem:
        raise BookkeepingError("The chosen sheets or columns could not be read.") from problem
    by_sheet: dict[str, dict[int, str | None]] = defaultdict(dict)
    for change in changes:
        by_sheet[change.sheet][change.column] = change.field
    file_name = file.filename or "The file"
    # One byte past the limit is enough to see that a file is too big.
    found = reader.read_file(file.file.read(MAX_SHEET_FILE_BYTES + 1), file_name, chosen, by_sheet, day_first)
    return _out(file_name, found)


def _out(file_name: str, found: reader.FilePreview) -> PreviewOut:
    cards, problems = found.cards, found.problems
    shown = cards[:CARDS_SHOWN]
    for card in shown:
        fill_in_from_title(card)
    return PreviewOut(
        file_name=file_name,
        fields=[FieldOut(key=field.key, label=field.label) for field in FIELDS],
        sheets=[_sheet_out(sheet) for sheet in found.sheets],
        totals=_totals(cards, problems),
        cards=shown,
        more_cards=len(cards) - len(shown),
        problems=problems[:PROBLEMS_SHOWN],
        more_problems=max(0, len(problems) - PROBLEMS_SHOWN),
        warnings=found.warnings,
    )


def _totals(cards: list[CardDraft], problems: list[ProblemRow]) -> TotalsOut:
    return TotalsOut(
        cards=sum(card.cards for card in cards),
        rows=len(cards),
        cost_cents=sum(int(card.details["cost_cents"]) for card in cards),
        purchase_fees_cents=sum(int(card.details["purchase_fees_cents"] or 0) for card in cards),
        sold=sum(card.cards for card in cards if card.is_sold),
        listed=sum(card.cards for card in cards if card.details["status"] == CardStatus.LISTED),
        problem_rows=len(problems),
    )


def _sheet_out(sheet: reader.SheetPreview) -> SheetOut:
    return SheetOut(
        name=sheet.name,
        kind=sheet.kind,
        is_read=sheet.is_read,
        reason=sheet.reason,
        recognised_as=sheet.match.export.name if sheet.match and sheet.match.export else None,
        heading_row=sheet.table.heading_row if sheet.table else None,
        rows_skipped=sheet.result.rows_skipped,
        cards=sum(card.cards for card in sheet.result.cards),
        columns=sheet.match.columns if sheet.match else [],
        warnings=[*(sheet.match.warnings if sheet.is_read and sheet.match else []), *sheet.result.warnings],
    )
