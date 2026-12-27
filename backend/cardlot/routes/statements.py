"""Statements of any bank, credit card or payment app (#432, services/any_statements.py).

POST /api/bookkeeping/statements/preview   multipart ``file`` and ``account_id``: how CARDLOT reads it. Saves nothing.
POST /api/bookkeeping/statements           the same, plus ``seen`` of the preview the person said yes to

Both take a person's answers:
    ``columns``      JSON object of column number -> what it is, or null for one that isn't used
    ``day_first``    true when 3/4/2026 is April 3
    ``plus_is_out``  true when a plus is money that went out, as many credit cards print a purchase
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Form, Request, UploadFile
from pydantic import BaseModel, ConfigDict, TypeAdapter

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..imports.any_sheet.files import MAX_SHEET_FILE_BYTES
from ..imports.any_statement import Choices, Column, StatementLine
from ..services import any_statements

router = APIRouter(prefix="/api/bookkeeping/statements", tags=["bookkeeping feeds"])

LINES_SHOWN = 100
LEFT_OUT_SHOWN = 100

# What the preview calls them, in the order it lists them.
COLUMN_WORDS = {
    Column.DATE: "Date",
    Column.DESCRIPTION: "Description",
    Column.AMOUNT: "Amount",
    Column.MONEY_OUT: "Money out",
    Column.MONEY_IN: "Money in",
    Column.DIRECTION: "Says debit or credit",
    Column.BALANCE: "Balance",
    Column.CHECK_NUMBER: "Check number",
    Column.TRANSACTION_ID: "Transaction ID",
    Column.STATUS: "Status",
    Column.CURRENCY: "Currency",
}


class FromReader(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ColumnOut(FromReader):
    index: int
    heading: str
    column: Column | None
    samples: list[str]


class LineOut(FromReader):
    row: int
    line_date: date
    description: str
    amount_cents: int


class LeftOutOut(FromReader):
    row: int
    reason: str
    text: str


class SomeLinesOut(BaseModel):
    count: int
    money_in_cents: int
    money_out_cents: int
    lines: list[LineOut]  # the first ones


class StatementOut(BaseModel):
    """``has_own_importer``: send the file to /uploads instead, and nothing else here counts."""

    has_own_importer: bool = False
    choices: dict[Column, str] = COLUMN_WORDS
    columns: list[ColumnOut] = []
    missing: list[str] = []
    asks_day_first: bool = False
    asks_plus_is_out: bool = False
    day_first: bool | None = None
    plus_is_out: bool | None = None
    is_clear: bool = True
    new: SomeLinesOut | None = None
    maybe_in: SomeLinesOut | None = None
    already_in: int = 0
    left_out: list[LeftOutOut] = []
    left_out_count: int = 0
    warnings: list[str] = []
    seen: str = ""


class ImportedOut(BaseModel):
    added: int
    already_in: int


COLUMN_CHOICES = TypeAdapter(dict[int, Column | None])


def _choices(
    columns: Annotated[str | None, Form()] = None,
    day_first: Annotated[bool | None, Form()] = None,
    plus_is_out: Annotated[bool | None, Form()] = None,
) -> Choices:
    try:
        chosen = COLUMN_CHOICES.validate_json(columns) if columns else {}
    except ValueError as problem:
        raise BookkeepingError("The chosen columns could not be read.") from problem
    return Choices(chosen, day_first, plus_is_out)


ChoicesForm = Annotated[Choices, Depends(_choices)]


@router.post("/preview")
def preview_statement(
    file: UploadFile, account_id: Annotated[int, Form()], session: DbSession, user: CurrentUser, choices: ChoicesForm
) -> StatementOut:
    data = _data(file)
    if any_statements.has_own_importer(session, data, account_id):
        return StatementOut(has_own_importer=True)
    found = any_statements.preview(session, user, data, file.filename or "The file", account_id, choices)
    read = found.statement
    return StatementOut(
        columns=[ColumnOut.model_validate(each) for each in read.columns],
        missing=read.missing,
        asks_day_first=read.asks_day_first,
        asks_plus_is_out=read.asks_plus_is_out,
        day_first=read.day_first,
        plus_is_out=read.plus_is_out,
        is_clear=read.is_clear,
        new=_some_lines(found.new),
        maybe_in=_some_lines(found.maybe_in),
        already_in=len(found.already_in),
        left_out=[LeftOutOut.model_validate(each) for each in read.left_out[:LEFT_OUT_SHOWN]],
        left_out_count=len(read.left_out),
        warnings=read.warnings,
        seen=found.seen,
    )


@router.post("")
def import_statement(
    file: UploadFile,
    account_id: Annotated[int, Form()],
    seen: Annotated[str, Form()],
    request: Request,
    session: DbSession,
    user: CurrentUser,
    choices: ChoicesForm,
    bring_in_doubts: Annotated[bool, Form()] = False,
) -> ImportedOut:
    result = any_statements.save(
        session,
        user,
        _data(file),
        file.filename or "The file",
        account_id,
        choices,
        seen=seen,
        bring_in_doubts=bring_in_doubts,
        files_dir=request.app.state.files_dir,
    )
    session.commit()
    return ImportedOut(added=len(result.added), already_in=result.skipped_duplicates)


def _data(file: UploadFile) -> bytes:
    # One byte past the limit is enough to see that a file is too big.
    return file.file.read(MAX_SHEET_FILE_BYTES + 1)


def _some_lines(lines: Iterable[StatementLine]) -> SomeLinesOut:
    lines = list(lines)
    return SomeLinesOut(
        count=len(lines),
        money_in_cents=sum(line.amount_cents for line in lines if line.amount_cents > 0),
        money_out_cents=-sum(line.amount_cents for line in lines if line.amount_cents < 0),
        lines=[LineOut.model_validate(line) for line in lines[:LINES_SHOWN]],
    )
