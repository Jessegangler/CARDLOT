"""Reports: /api/bookkeeping/reports (flowchart B9 C). Every report takes ``format=pdf``, ``xlsx`` or ``csv`` to
download what the screen shows."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import Response

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Account
from ..services import report_files, reports, statements
from ..services.report_files import FileFormat
from ..services.statements import CompareBy

router = APIRouter(prefix="/api/bookkeeping/reports", tags=["bookkeeping reports"])

ReportFormat = Literal["json"] | FileFormat


@router.get("/profit-and-loss", response_model=None)
def profit_and_loss(
    date_from: date,
    date_to: date,
    session: DbSession,
    _user: CurrentUser,
    compare: int = 0,
    by: CompareBy = CompareBy.MONTH,
    format: ReportFormat = "json",
) -> dict | Response:
    """``compare`` puts that many earlier periods beside this one, each a month, quarter or year (``by``) before."""
    return _respond(statements.profit_and_loss(session, date_from, date_to, compare, by), format)


@router.get("/balance-sheet", response_model=None)
def balance_sheet(
    as_of: date,
    session: DbSession,
    _user: CurrentUser,
    compare: int = 0,
    by: CompareBy = CompareBy.MONTH,
    format: ReportFormat = "json",
) -> dict | Response:
    return _respond(statements.balance_sheet(session, as_of, compare, by), format)


@router.get("/trial-balance", response_model=None)
def trial_balance(
    as_of: date,
    session: DbSession,
    _user: CurrentUser,
    compare: int = 0,
    by: CompareBy = CompareBy.MONTH,
    format: ReportFormat = "json",
) -> dict | Response:
    return _respond(statements.trial_balance(session, as_of, compare, by), format)


@router.get("/account-transactions", response_model=None)
def account_transactions(
    account_id: int,
    date_from: date,
    date_to: date,
    session: DbSession,
    _user: CurrentUser,
    format: ReportFormat = "json",
) -> dict | Response:
    """The drill-down behind any number in a report."""
    account = session.get(Account, account_id)
    if account is None:
        raise NotFound(f"Account {account_id} does not exist.")
    opening, rows = reports.account_transactions(session, account_id, date_from, date_to)
    if format == "json":
        return {"account_id": account_id, "opening_balance_cents": opening, "rows": [asdict(row) for row in rows]}
    period = f"{date_from.isoformat()} to {date_to.isoformat()}"
    return _file(report_files.transactions_grid(account.name, period, rows), "account-transactions", format)


def _respond(statement: statements.Statement, format: ReportFormat) -> dict | Response:
    if format == "json":
        return asdict(statement)
    return _file(report_files.statement_grid(statement), statement.key.value, format)


def _file(grid: report_files.Grid, name: str, file_format: FileFormat) -> Response:
    return Response(
        content=report_files.write(grid, file_format),
        media_type=report_files.MEDIA_TYPES[file_format],
        headers={"Content-Disposition": f'attachment; filename="{name}.{file_format.value}"'},
    )
