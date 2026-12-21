"""Month end, sales tax, year end and reports: /api/bookkeeping/periods, /tax-quarters, /reports (B8, B9 C).

Every report takes ``format=csv`` to download the same rows as a CSV file.
"""

from __future__ import annotations

import csv
import io
from dataclasses import asdict
from datetime import date
from enum import StrEnum

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import Channel
from ..money import fmt
from ..services import periods, reports
from .bookkeeping import EntryOut, entry_detail

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping close and reports"])

CSV_MEDIA_TYPE = "text/csv"


class ReportFormat(StrEnum):
    JSON = "json"
    CSV = "csv"


class UnlockIn(BaseModel):
    reason: str


class TaxPaymentIn(BaseModel):
    entry_date: date
    amount_cents: int


@router.get("/periods/{month}/close-checks")
def close_checks(month: str, session: DbSession, _user: CurrentUser) -> list[dict]:
    return [asdict(check) for check in periods.close_checks(session, month)]


@router.post("/periods/{month}/lock")
def lock(month: str, session: DbSession, user: CurrentUser) -> dict[str, str]:
    """Jesse only, and only when every blocking check is green."""
    periods.lock_month(session, user, month)
    session.commit()
    return {"month": month, "status": "locked"}


@router.post("/periods/{month}/unlock")
def unlock(month: str, body: UnlockIn, session: DbSession, user: CurrentUser) -> dict[str, str]:
    periods.unlock_month(session, user, month, body.reason)
    session.commit()
    return {"month": month, "status": "open"}


@router.get("/tax-quarters/{quarter}")
def tax_quarter(quarter: str, session: DbSession, _user: CurrentUser) -> dict:
    return asdict(periods.sales_tax_quarter(session, quarter))


@router.post("/tax-quarters/{quarter}/payment")
def tax_payment(quarter: str, body: TaxPaymentIn, session: DbSession, user: CurrentUser) -> EntryOut:
    entry = periods.pay_sales_tax(
        session, user, entry_date=body.entry_date, quarter=quarter, amount_cents=body.amount_cents
    )
    session.commit()
    return entry_detail(entry)


@router.post("/year-end/{year}/profit-split")
def profit_split(year: int, session: DbSession, user: CurrentUser) -> EntryOut:
    entry = periods.split_year_profit(session, user, year)
    session.commit()
    return entry_detail(entry)


@router.get("/reports/profit-and-loss", response_model=None)
def profit_and_loss(
    date_from: date,
    date_to: date,
    session: DbSession,
    _user: CurrentUser,
    channel: Channel | None = None,
    format: ReportFormat = ReportFormat.JSON,
) -> dict | Response:
    return _respond(reports.profit_and_loss(session, date_from, date_to, channel), format)


@router.get("/reports/balance-sheet", response_model=None)
def balance_sheet(
    as_of: date, session: DbSession, _user: CurrentUser, format: ReportFormat = ReportFormat.JSON
) -> dict | Response:
    return _respond(reports.balance_sheet(session, as_of), format)


@router.get("/reports/trial-balance", response_model=None)
def trial_balance(
    as_of: date, session: DbSession, _user: CurrentUser, format: ReportFormat = ReportFormat.JSON
) -> dict | Response:
    return _respond(reports.trial_balance(session, as_of), format)


@router.get("/reports/account-transactions", response_model=None)
def account_transactions(
    account_id: int,
    date_from: date,
    date_to: date,
    session: DbSession,
    _user: CurrentUser,
    format: ReportFormat = ReportFormat.JSON,
) -> dict | Response:
    """The drill-down behind any number in a report."""
    opening, rows = reports.account_transactions(session, account_id, date_from, date_to)
    if format == ReportFormat.CSV:
        table = [["Date", "Reference", "Description", "Debit", "Credit", "Running balance"]]
        table += [
            [
                row.entry_date.isoformat(),
                row.reference,
                row.description,
                fmt(row.debit_cents, blank_zero=True),
                fmt(row.credit_cents, blank_zero=True),
                fmt(row.running_balance_cents),
            ]
            for row in rows
        ]
        return _csv_response(table, f"account-transactions-{account_id}")
    return {"account_id": account_id, "opening_balance_cents": opening, "rows": [asdict(row) for row in rows]}


def _respond(report: reports.Report, format: ReportFormat) -> dict | Response:
    if format == ReportFormat.CSV:
        table = [[report.title], ["Code", "Account", "Amount"]]
        for section in report.sections:
            table.append([section.title])
            table += [[row.code or "", row.name, fmt(row.amount_cents)] for row in section.rows]
            table.append(["", f"Total {section.title}", fmt(section.total_cents)])
        table += [
            ["", name.removesuffix("_cents").replace("_", " ").capitalize(), fmt(value)]
            for name, value in report.totals.items()
        ]
        return _csv_response(table, report.key)
    return {
        "key": report.key,
        "title": report.title,
        "date_from": report.date_from,
        "date_to": report.date_to,
        "sections": [
            {"title": section.title, "total_cents": section.total_cents, "rows": [asdict(row) for row in section.rows]}
            for section in report.sections
        ],
        "totals": report.totals,
    }


def _csv_response(table: list[list[str]], name: str) -> Response:
    buffer = io.StringIO()
    csv.writer(buffer).writerows(table)
    return Response(
        content=buffer.getvalue(),
        media_type=CSV_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{name}.csv"'},
    )
