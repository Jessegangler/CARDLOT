"""Bring in anyone's inventory sheet (#433).

POST /api/inventory/import-previews   multipart ``file`` (CSV or .xlsx): how CARDLOT understands it. Saves nothing.
POST /api/inventory/imports           the same, plus ``cards``, ``cost_cents`` and ``seen`` of the preview the person
                                      said yes to
GET  /api/inventory/imports           the latest ones, and whether each can be undone
POST /api/inventory/imports/{id}/undo
PATCH /api/inventory/imports/{id}     {name}: what its cards are found by in the inventory

Both uploads take these choices:
    ``sheets``       JSON list of the sheet names to read; without it, every sheet that looks like an inventory
    ``corrections``  JSON list of {sheet, column, field}: a person's own choices. ``field`` null keeps the column as an
                     extra field on each card, and "leave_out" skips it
    ``day_first``    true when 3/4/2026 is April 3
    ``leave_out``    JSON list of {sheet, row}. Rows with a problem are always left out
    ``typed``        JSON list of {sheet, row, column, value}: what a person typed in place of a cell
    ``bring_in_doubts``  JSON list of the kinds of doubt whose rows come in, though they may be in already
    ``bring_in_rows``    JSON list of {sheet, row, bring_in}: the same for one row, whatever its kind says
    ``boxes``        JSON list of {sheet, row, becomes}: "cards", "pile" or "out" for a row with many cards
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Form, UploadFile
from pydantic import BaseModel, Field, TypeAdapter

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..imports.any_sheet import preview as reader
from ..imports.any_sheet.drafts import CardDraft, ProblemRow, fill_in_from_title
from ..imports.any_sheet.fields import FIELDS
from ..imports.any_sheet.files import MAX_SHEET_FILE_BYTES
from ..imports.any_sheet.matching import ColumnMatch
from ..models import CardStatus, InventoryImport, as_utc
from ..permissions import Permission, require
from ..services import import_names, inventory_imports
from ..services.cards_already_in import Asked, Doubt
from ..services.import_piles import Becomes, Box
from ..services.inventory_imports import Choices, Reading

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

CARDS_SHOWN = 50
ASKED_SHOWN = 20  # of each kind of doubt. A kind with no more than this is asked row by row
BOXES_SHOWN = 50
PROBLEMS_SHOWN = 5_000  # the screen offers them as a file, so nearly always all of them
LEFT_BLANK_SHOWN = 200  # these cards come in anyway


class CorrectionIn(BaseModel):
    sheet: str
    column: int
    field: str | None


class RowIn(BaseModel):
    sheet: str
    row: int


class TypedIn(RowIn):
    column: int
    value: str


class BringInRowIn(RowIn):
    bring_in: bool


class BoxIn(RowIn):
    becomes: Becomes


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
    asks_day_first: bool
    warnings: list[str]


class TotalsOut(BaseModel):
    cards: int
    rows: int
    cost_cents: int
    purchase_fees_cents: int
    sold: int
    listed: int
    problem_rows: int


class SomeCardsOut(BaseModel):
    rows: int
    cards: int
    cost_cents: int


class AskedRowOut(BaseModel):
    """A row that may be a card that is in already, and that card."""

    sheet: str
    row: int
    title: str
    cost_cents: int
    serial: str
    card_title: str
    card_cost_cents: int
    bring_in: bool


class DoubtOut(SomeCardsOut):
    kind: Doubt
    bring_in: bool  # what was chosen for the whole kind
    first_rows: list[AskedRowOut]


class AgainOut(BaseModel):
    """The cards of the file that are in already. ``left_out`` are the sure ones and the asked ones that stay out."""

    in_file: SomeCardsOut
    sure: SomeCardsOut
    left_out: SomeCardsOut
    doubts: list[DoubtOut]


class BoxOut(BaseModel):
    """A row with many cards. ``cards_in_pile``: how many our pile with the same name has. null: there is none."""

    sheet: str
    row: int
    name: str
    cards: int
    cost_cents: int
    asking_price_cents: int | None
    becomes: Becomes
    cards_in_pile: int | None


class PreviewOut(BaseModel):
    file_name: str
    already_in: str  # why this same file can't be saved again, or ""
    fields: list[FieldOut]
    sheets: list[SheetOut]
    totals: TotalsOut  # of what comes in
    again: AgainOut
    boxes: list[BoxOut]
    more_boxes: int
    seen: str  # to send back with the save
    cards: list[CardDraft]
    more_cards: int
    problems: list[ProblemRow]
    more_problems: int
    left_blank: list[ProblemRow]  # cards that come in without what a cell says, because it can't be read
    more_left_blank: int
    warnings: list[str]


class ImportOut(BaseModel):
    """One spreadsheet that was brought in, and whether it can be undone."""

    id: int
    created_at: datetime
    created_by: str
    file_name: str
    name: str
    cards: int
    rows: int
    cost_cents: int
    pile_cards: int  # of ``cards``, the ones that went in low-value piles
    sold_cards: int
    rows_left_out: int
    rows_already_in: int
    undone_at: datetime | None
    can_undo: bool
    why_not: str


SHEET_NAMES = TypeAdapter(list[str])
CORRECTIONS = TypeAdapter(list[CorrectionIn])
ROWS = TypeAdapter(list[RowIn])
TYPED = TypeAdapter(list[TypedIn])
DOUBTS = TypeAdapter(list[Doubt])
BRING_IN_ROWS = TypeAdapter(list[BringInRowIn])
BOXES = TypeAdapter(list[BoxIn])


def _choices(
    sheets: Annotated[str | None, Form()] = None,
    corrections: Annotated[str | None, Form()] = None,
    day_first: Annotated[bool | None, Form()] = None,
    leave_out: Annotated[str | None, Form()] = None,
    typed: Annotated[str | None, Form()] = None,
    bring_in_doubts: Annotated[str | None, Form()] = None,
    bring_in_rows: Annotated[str | None, Form()] = None,
    boxes: Annotated[str | None, Form()] = None,
) -> Choices:
    try:
        chosen = SHEET_NAMES.validate_json(sheets) if sheets else None
        changes = CORRECTIONS.validate_json(corrections) if corrections else []
        rows = ROWS.validate_json(leave_out) if leave_out else []
        typed_cells = TYPED.validate_json(typed) if typed else []
        doubts = DOUBTS.validate_json(bring_in_doubts) if bring_in_doubts else []
        answers = BRING_IN_ROWS.validate_json(bring_in_rows) if bring_in_rows else []
        box_answers = BOXES.validate_json(boxes) if boxes else []
    except ValueError as problem:
        raise BookkeepingError("The chosen sheets, columns or rows could not be read.") from problem
    by_sheet: dict[str, dict[int, str | None]] = defaultdict(dict)
    for change in changes:
        by_sheet[change.sheet][change.column] = change.field
    typed_by_sheet: dict[str, dict[int, dict[int, str]]] = defaultdict(lambda: defaultdict(dict))
    for cell in typed_cells:
        typed_by_sheet[cell.sheet][cell.row][cell.column] = cell.value
    return Choices(
        chosen,
        by_sheet,
        day_first,
        frozenset((row.sheet, row.row) for row in rows),
        typed_by_sheet,
        frozenset(doubts),
        {(row.sheet, row.row): row.bring_in for row in answers},
        {(row.sheet, row.row): row.becomes for row in box_answers},
    )


ChoicesForm = Annotated[Choices, Depends(_choices)]


@router.post("/import-previews")
def preview_import(file: UploadFile, session: DbSession, user: CurrentUser, choices: ChoicesForm) -> PreviewOut:
    """Not ``async``: reading 10,000 rows takes seconds, and the other screens must not wait for it."""
    require(user, "bring in an inventory", Permission.BULK_CHANGE)
    file_name, data = _uploaded(file)
    found = inventory_imports.read(session, data, file_name, choices)
    return _out(file_name, found, choices, inventory_imports.already_in(session, data))


@router.post("/imports")
def save_import(
    file: UploadFile,
    session: DbSession,
    user: CurrentUser,
    choices: ChoicesForm,
    cards: Annotated[int, Form()],
    cost_cents: Annotated[int, Form()],
    seen: Annotated[str, Form()],
) -> ImportOut:
    file_name, data = _uploaded(file)
    made = inventory_imports.save(
        session, user, data, file_name, choices, seen_cards=cards, seen_cost_cents=cost_cents, seen=seen
    )
    session.commit()
    return _import_out(made, "")


@router.get("/imports")
def recent_imports(session: DbSession, _user: CurrentUser) -> list[ImportOut]:
    return [_import_out(each.row, each.why_not) for each in inventory_imports.recent(session)]


@router.post("/imports/{import_id}/undo")
def undo_import(import_id: int, session: DbSession, user: CurrentUser) -> ImportOut:
    row = inventory_imports.undo(session, user, import_id)
    session.commit()
    return _import_out(row, "This import is already undone.")


class ImportNameIn(BaseModel):
    name: str = Field(max_length=import_names.LONGEST_NAME)


@router.patch("/imports/{import_id}")
def rename_import(import_id: int, body: ImportNameIn, session: DbSession, user: CurrentUser) -> dict[str, str]:
    row = import_names.rename(session, user, import_id, body.name)
    session.commit()
    return {"name": row.name}


def _uploaded(file: UploadFile) -> tuple[str, bytes]:
    # One byte past the limit is enough to see that a file is too big.
    return file.filename or "The file", file.file.read(MAX_SHEET_FILE_BYTES + 1)


def _import_out(row: InventoryImport, why_not: str) -> ImportOut:
    return ImportOut(
        id=row.id,
        created_at=as_utc(row.created_at),
        created_by=(row.created_by.display_name or row.created_by.username) if row.created_by else "",
        file_name=row.file_name,
        name=import_names.shown_name(row),
        cards=row.cards,
        rows=row.rows,
        cost_cents=row.cost_cents,
        pile_cards=row.pile_cards,
        sold_cards=row.sold_cards,
        rows_left_out=row.rows_left_out,
        rows_already_in=row.rows_already_in,
        undone_at=as_utc(row.undone_at) if row.undone_at else None,
        can_undo=not why_not,
        why_not=why_not,
    )


def _out(file_name: str, reading: Reading, choices: Choices, already_in: str) -> PreviewOut:
    found, cards = reading.file, reading.cards
    problems, seen = found.problems, reading.seen  # before the titles fill in the cards that are shown
    coming_in = {(card.sheet, card.row) for card in cards}
    left_blank = [row for row in found.left_blank if (row.sheet, row.row) in coming_in]
    shown = cards[:CARDS_SHOWN]
    for card in shown:
        fill_in_from_title(card)
    return PreviewOut(
        file_name=file_name,
        already_in=already_in,
        fields=[FieldOut(key=field.key, label=field.label) for field in FIELDS],
        sheets=[_sheet_out(sheet) for sheet in found.sheets],
        totals=_totals(cards, problems),
        again=_again_out(reading, choices),
        boxes=[_box_out(box) for box in reading.boxes[:BOXES_SHOWN]],
        more_boxes=max(0, len(reading.boxes) - BOXES_SHOWN),
        seen=seen,
        cards=shown,
        more_cards=len(cards) - len(shown),
        problems=problems[:PROBLEMS_SHOWN],
        more_problems=max(0, len(problems) - PROBLEMS_SHOWN),
        left_blank=left_blank[:LEFT_BLANK_SHOWN],
        more_left_blank=max(0, len(left_blank) - LEFT_BLANK_SHOWN),
        warnings=found.warnings,
    )


def _again_out(reading: Reading, choices: Choices) -> AgainOut:
    again = reading.again
    sure = [draft for draft, _card in again.sure]
    boxes_out = [box.draft for box in reading.boxes if box.becomes == Becomes.OUT]
    return AgainOut(
        in_file=_some_cards(reading.file.cards),
        sure=_some_cards(sure),
        left_out=_some_cards([*sure, *(each.draft for each in again.asked if not choices.brings_in(each)), *boxes_out]),
        doubts=[
            DoubtOut(
                **_some_cards([each.draft for each in asked]).model_dump(),
                kind=doubt,
                bring_in=doubt in choices.bring_in_doubts,
                first_rows=[_asked_out(each, choices) for each in asked[:ASKED_SHOWN]],
            )
            for doubt in Doubt
            if (asked := [each for each in again.asked if each.doubt == doubt])
        ],
    )


def _box_out(box: Box) -> BoxOut:
    return BoxOut(
        sheet=box.draft.sheet,
        row=box.draft.row,
        name=box.name,
        cards=box.draft.cards,
        cost_cents=int(box.draft.details["cost_cents"]),
        asking_price_cents=box.asking_price_cents,
        becomes=box.becomes,
        cards_in_pile=box.cards_in_pile,
    )


def _some_cards(drafts: list[CardDraft]) -> SomeCardsOut:
    return SomeCardsOut(
        rows=len(drafts),
        cards=inventory_imports.total_cards(drafts),
        cost_cents=inventory_imports.total_cost_cents(drafts),
    )


def _asked_out(asked: Asked, choices: Choices) -> AskedRowOut:
    return AskedRowOut(
        sheet=asked.draft.sheet,
        row=asked.draft.row,
        title=str(asked.draft.details["description"]),
        cost_cents=int(asked.draft.details["cost_cents"]),
        serial=asked.card.serial,
        card_title=asked.card.title,
        card_cost_cents=asked.card.cost_cents,
        bring_in=choices.brings_in(asked),
    )


def _totals(cards: list[CardDraft], problems: list[ProblemRow]) -> TotalsOut:
    return TotalsOut(
        cards=inventory_imports.total_cards(cards),
        rows=len(cards),
        cost_cents=inventory_imports.total_cost_cents(cards),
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
        asks_day_first=sheet.result.asks_day_first,
        warnings=[*(sheet.match.warnings if sheet.is_read and sheet.match else []), *sheet.result.warnings],
    )
