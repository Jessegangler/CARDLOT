"""Month end, sales tax and year end: /api/bookkeeping/periods, /sales-tax and /year-end (B8)."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter, Request
from fastapi.responses import Response
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..services import periods, sales_tax_returns, year_end
from .bookkeeping import EntryOut, entry_detail

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping close"])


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


@router.get("/sales-tax/{state}/{period}")
def sales_tax_return(state: str, period: str, session: DbSession, _user: CurrentUser) -> dict:
    """The figures for one state and filing period: 2026-12, 2026-Q4 or 2026."""
    return asdict(sales_tax_returns.sales_tax_return(session, state, period))


@router.post("/sales-tax/{state}/{period}/payment")
def tax_payment(state: str, period: str, body: TaxPaymentIn, session: DbSession, user: CurrentUser) -> EntryOut:
    entry = sales_tax_returns.pay_sales_tax(
        session, user, entry_date=body.entry_date, state=state, period=period, amount_cents=body.amount_cents
    )
    session.commit()
    return entry_detail(entry)


@router.post("/year-end/{year}/profit-split")
def profit_split(year: int, session: DbSession, user: CurrentUser) -> EntryOut:
    entry = periods.split_year_profit(session, user, year)
    session.commit()
    return entry_detail(entry)


@router.get("/year-end/{year}/summary")
def year_end_summary(year: int, session: DbSession, _user: CurrentUser) -> dict:
    """``{year, net_profit_cents, partner_shares: {name: cents}, share_words: {name: "40%"},
    no_split_because, platform_sales: {ebay, whatnot}, place_sales}``"""
    return asdict(year_end.tax_summary(session, year))


@router.get("/year-end/{year}/package", response_class=Response)
def year_end_package(year: int, request: Request, session: DbSession, _user: CurrentUser) -> Response:
    """B8 C: one zip for the accountant with every report, the general ledger and the year's uploaded files."""
    content = year_end.year_end_package(session, year, request.app.state.files_dir)
    return Response(
        content=content,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{year_end.package_name(year)}"'},
    )
