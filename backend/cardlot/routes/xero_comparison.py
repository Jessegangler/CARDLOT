"""POST /api/bookkeeping/xero-comparison: CARDLOT's balances next to those in a Xero Journal Report (issue #140)."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Form, UploadFile
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..errors import ImportRefused
from ..imports.spreadsheet import is_xlsx, xlsx_rows
from ..services import xero_comparison
from ..services.uploads import KIND_NAMES, detect_kind

JOURNAL_REPORT = "xero_journal_report"

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping"])


class ComparedEntryOut(BaseModel):
    entry_date: date
    reference: str
    amount_cents: int
    has_match: bool


class SideTotalsOut(BaseModel):
    balance_cents: int
    month_cents: int


class AccountComparisonOut(BaseModel):
    code: str
    name: str
    in_xero: bool
    in_cardlot: bool
    matches: bool
    xero: SideTotalsOut
    cardlot: SideTotalsOut
    difference_cents: int
    month_difference_cents: int
    xero_entries: list[ComparedEntryOut]
    cardlot_entries: list[ComparedEntryOut]


class XeroComparisonOut(BaseModel):
    month_from: date
    date_to: date
    first_journal_date: date
    last_journal_date: date
    accounts: list[AccountComparisonOut]


@router.post("/xero-comparison")
async def compare_with_xero(
    file: UploadFile,
    date_from: Annotated[date, Form()],
    date_to: Annotated[date, Form()],
    session: DbSession,
    user: CurrentUser,
) -> XeroComparisonOut:
    """The Journal Report from the first day of the books (``date_from``) to the day to compare (``date_to``).
    Amounts are debits minus credits. Saves nothing, not even a copy of the file. Approver only."""
    data = await file.read()
    if not is_xlsx(data) or (kind := detect_kind(data)) != JOURNAL_REPORT:
        what = KIND_NAMES[kind] if is_xlsx(data) else "not an Excel file"
        raise ImportRefused(
            f"{file.filename} is {what}. Choose {KIND_NAMES[JOURNAL_REPORT]}, exported to Excel. "
            f"{xero_comparison.NOTHING_CHANGED}"
        )
    result = xero_comparison.compare(session, user, xlsx_rows(data), date_from, date_to)
    accounts = [
        AccountComparisonOut(
            **asdict(account),
            matches=account.matches,
            difference_cents=account.difference_cents,
            month_difference_cents=account.month_difference_cents,
        )
        for account in result.accounts
    ]
    return XeroComparisonOut(
        month_from=result.month_from,
        date_to=result.date_to,
        first_journal_date=result.first_journal_date,
        last_journal_date=result.last_journal_date,
        accounts=accounts,
    )
