"""/api/bookkeeping/starting-balances: start the books from another program or from nothing (#589).

GET                 what they started with, or whether they can be started
POST /preview       read a file: each account in it and where it would go. Saves nothing.
POST                book the balances
POST /undo          take them out again
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, UploadFile
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..imports import balance_list
from ..imports.any_sheet.files import MAX_SHEET_FILE_BYTES
from ..services import starting_balances

MOST_LINES = 2_000

router = APIRouter(prefix="/api/bookkeeping/starting-balances", tags=["bookkeeping"])


class StartedLineOut(BaseModel):
    account: str
    debit_cents: int
    credit_cents: int


class StatusOut(BaseModel):
    """``balance_date`` is null until the books are started. ``why_not``: why they can't be, or can't be undone."""

    balance_date: date | None
    lines: list[StartedLineOut]
    why_not: str
    cards_cost_cents: int
    inventory_difference_cents: int | None
    cards_account_id: int | None
    on_the_way_account_id: int | None
    sales_tax_account_id: int | None


class PreviewRowOut(BaseModel):
    """``amount_cents`` is debits minus credits when ``side_known``, else as the file has it. With neither
    ``account_id`` nor ``new_type`` the person has to say where it goes."""

    row: int
    number: str
    name: str
    amount_cents: int
    side_known: bool
    account_id: int | None
    new_type: str


class PreviewOut(BaseModel):
    file_name: str
    as_of: date | None
    warnings: list[str]
    rows: list[PreviewRowOut]


class LineIn(BaseModel):
    debit_cents: int = Field(default=0, ge=0)
    credit_cents: int = Field(default=0, ge=0)
    account_id: int | None = None
    new_name: str = Field(default="", max_length=160)
    new_type: str = ""
    new_code: str = Field(default="", max_length=20)


class StartIn(BaseModel):
    balance_date: date
    lines: list[LineIn] = Field(max_length=MOST_LINES)
    rest_to_owners: bool = False


@router.get("")
def get_status(session: DbSession, _user: CurrentUser) -> StatusOut:
    return _status_out(session)


@router.post("/preview")
def preview(file: UploadFile, session: DbSession, _user: CurrentUser) -> PreviewOut:
    file_name = file.filename or "The file"
    # One byte past the limit is enough to see that a file is too big.
    balances = balance_list.read(file.file.read(MAX_SHEET_FILE_BYTES + 1), file_name)
    return PreviewOut(
        file_name=file_name,
        as_of=balances.as_of,
        warnings=balances.warnings,
        rows=[preview_row(each) for each in starting_balances.suggest(session, balances.rows)],
    )


def preview_row(suggested: starting_balances.Suggestion) -> PreviewRowOut:
    return PreviewRowOut(
        row=suggested.row.row,
        number=suggested.row.number,
        name=suggested.row.name,
        amount_cents=suggested.row.amount_cents,
        side_known=suggested.row.side_known,
        account_id=suggested.account_id,
        new_type=suggested.new_type,
    )


@router.post("", status_code=201)
def start(body: StartIn, session: DbSession, user: CurrentUser) -> StatusOut:
    lines = [starting_balances.StartLine(**line.model_dump()) for line in body.lines]
    starting_balances.start(session, user, body.balance_date, lines, body.rest_to_owners)
    session.commit()
    return _status_out(session)


@router.post("/undo")
def undo(session: DbSession, user: CurrentUser) -> StatusOut:
    starting_balances.undo(session, user)
    session.commit()
    return _status_out(session)


def _status_out(session: DbSession) -> StatusOut:
    now = starting_balances.status(session)
    return StatusOut(
        balance_date=now.entry.entry_date if now.entry else None,
        lines=[
            StartedLineOut(
                account=starting_balances.label(line), debit_cents=line.debit_cents, credit_cents=line.credit_cents
            )
            for line in (now.entry.lines if now.entry else [])
        ],
        why_not=now.why_not,
        cards_cost_cents=now.cards_cost_cents,
        inventory_difference_cents=now.inventory.difference_cents if now.inventory else None,
        cards_account_id=now.cards_account_id,
        on_the_way_account_id=now.on_the_way_account_id,
        sales_tax_account_id=now.sales_tax_account_id,
    )
