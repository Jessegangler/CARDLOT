"""/api/bookkeeping/quickbooks-history: every past entry from QuickBooks' Journal report (#432, part 3).

POST /preview   read the file: how much is in it, and where each account would go. Saves nothing.
POST            bring it in, with ``goes_to`` for each account of the preview
"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Form, Request, UploadFile
from pydantic import BaseModel, Field, TypeAdapter

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..imports.any_sheet.files import MAX_SHEET_FILE_BYTES
from ..services import quickbooks_history
from ..services.starting_balances import StartLine
from .starting_balances import PreviewRowOut, preview_row

router = APIRouter(prefix="/api/bookkeeping/quickbooks-history", tags=["bookkeeping"])


class HistoryPreviewOut(BaseModel):
    entries: int
    first_day: date
    last_day: date
    accounts: list[PreviewRowOut]


class GoesToIn(BaseModel):
    """Which account the one first named in ``row`` is. Without ``account_id`` a new one is made."""

    row: int
    account_id: int | None = None
    new_name: str = Field(default="", max_length=160)
    new_type: str = ""
    new_code: str = Field(default="", max_length=20)


class HistoryImportedOut(BaseModel):
    entries: int
    first_day: date
    last_day: date


GOES_TO = TypeAdapter(list[GoesToIn])


@router.post("/preview")
def preview(file: UploadFile, session: DbSession, user: CurrentUser) -> HistoryPreviewOut:
    found = quickbooks_history.preview(session, user, _data(file), file.filename or "The file")
    return HistoryPreviewOut(
        entries=len(found.journal.entries),
        first_day=found.journal.first_day,
        last_day=found.journal.last_day,
        accounts=[preview_row(each) for each in found.accounts],
    )


@router.post("", status_code=201)
def bring_in(
    file: UploadFile, goes_to: Annotated[str, Form()], request: Request, session: DbSession, user: CurrentUser
) -> HistoryImportedOut:
    try:
        chosen = GOES_TO.validate_json(goes_to)
    except ValueError as problem:
        raise BookkeepingError("Where the accounts go could not be read. Nothing was imported.") from problem
    done = quickbooks_history.save(
        session,
        user,
        _data(file),
        file.filename or "The file",
        {each.row: StartLine(**each.model_dump(exclude={"row"})) for each in chosen},
        request.app.state.files_dir,
    )
    session.commit()
    return HistoryImportedOut(entries=done.entries, first_day=done.first_day, last_day=done.last_day)


def _data(file: UploadFile) -> bytes:
    # One byte past the limit is enough to see that a file is too big.
    return file.file.read(MAX_SHEET_FILE_BYTES + 1)
