"""Reports: /api/bookkeeping/reports (flowchart B9 C). Every report takes ``format=pdf``, ``xlsx`` or ``csv`` to
download what the screen shows."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..services import business, ledger_reports, report_files, statements
from ..services.report_files import FileFormat
from ..services.statements import CompareBy
from .bookkeeping import EntryOut, entry_summary, line_out_of_row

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
    return _respond(session, statements.profit_and_loss(session, date_from, date_to, compare, by), format)


@router.get("/balance-sheet", response_model=None)
def balance_sheet(
    as_of: date,
    session: DbSession,
    _user: CurrentUser,
    compare: int = 0,
    by: CompareBy = CompareBy.MONTH,
    format: ReportFormat = "json",
) -> dict | Response:
    return _respond(session, statements.balance_sheet(session, as_of, compare, by), format)


@router.get("/trial-balance", response_model=None)
def trial_balance(
    as_of: date,
    session: DbSession,
    _user: CurrentUser,
    compare: int = 0,
    by: CompareBy = CompareBy.MONTH,
    format: ReportFormat = "json",
) -> dict | Response:
    return _respond(session, statements.trial_balance(session, as_of, compare, by), format)


class AccountActivityOut(BaseModel):
    account_id: int
    label: str
    opening_balance_cents: int
    rows: list[ledger_reports.ActivityRow]
    debit_cents: int
    credit_cents: int
    closing_balance_cents: int


@router.get("/account-transactions", response_model=list[AccountActivityOut])
def account_transactions(
    date_from: date,
    date_to: date,
    session: DbSession,
    _user: CurrentUser,
    account_id: Annotated[list[int] | None, Query()] = None,
    format: ReportFormat = "json",
) -> list[AccountActivityOut] | Response:
    """The entries behind any number in a report: one item per account asked for, or per account with anything booked
    in the dates when none is."""
    activities = ledger_reports.account_activity(session, account_id or [], date_from, date_to)
    if format == "json":
        return [
            AccountActivityOut(
                account_id=activity.account_id,
                label=activity.label,
                opening_balance_cents=activity.opening_balance_cents,
                rows=activity.rows,
                debit_cents=activity.debit_cents,
                credit_cents=activity.credit_cents,
                closing_balance_cents=activity.closing_balance_cents,
            )
            for activity in activities
        ]
    return _file(session, report_files.activity_grid(activities, date_from, date_to), "account-transactions", format)


class DailyBalanceOut(BaseModel):
    day: date
    balance_cents: int


@router.get("/daily-balances")
def daily_balances(
    account_id: int, date_from: date, date_to: date, session: DbSession, _user: CurrentUser
) -> list[DailyBalanceOut]:
    """The account's balance at the end of each day."""
    balances = ledger_reports.daily_balances(session, account_id, date_from, date_to)
    return [DailyBalanceOut(day=day, balance_cents=balance) for day, balance in balances]


class ReportedJournalOut(EntryOut):
    posted_at: datetime | None
    posted_by: str


@router.get("/journals", response_model=list[ReportedJournalOut])
def journal_report(
    date_from: date, date_to: date, session: DbSession, _user: CurrentUser, format: ReportFormat = "json"
) -> list[ReportedJournalOut] | Response:
    """Every booked entry of any kind with its debits and credits, newest first."""
    journals = ledger_reports.journals(session, date_from, date_to)
    if format != "json":
        return _file(session, report_files.journal_grid(journals, date_from, date_to), "journal-report", format)
    names = ledger_reports.usernames(session)
    return [
        ReportedJournalOut(
            **vars(entry_summary(journal.entry, journal.debit_total_cents)),
            lines=[line_out_of_row(line) for line in journal.lines],
            posted_at=journal.entry.posted_at,
            posted_by=names.get(journal.entry.posted_by_id, ""),
        )
        for journal in journals
    ]


def _respond(session: Session, statement: statements.Statement, format: ReportFormat) -> dict | Response:
    if format == "json":
        return asdict(statement)
    return _file(session, report_files.statement_grid(statement), statement.key.value, format)


def _file(session: Session, grid: report_files.Grid, name: str, file_format: FileFormat) -> Response:
    grid.organisation = business.report_name(session)
    return Response(
        content=report_files.write(grid, file_format),
        media_type=report_files.MEDIA_TYPES[file_format],
        headers={"Content-Disposition": f'attachment; filename="{name}.{file_format.value}"'},
    )
