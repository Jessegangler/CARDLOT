"""GET /api/bookkeeping/dashboard: the figures for the dashboard widgets (B11). See services/dashboard.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter

from ..deps import CurrentUser, DbSession
from ..services import dashboard

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping"])


@router.get("/dashboard")
def get_dashboard(session: DbSession, _user: CurrentUser) -> dict:
    """``{cash_flow: [{month, money_in_cents, money_out_cents}], profit_this_month, profit_year_to_date (each
    {income_cents, cost_of_sales_cents, expenses_cents, net_profit_cents}), sales_by_channel: {ebay, whatnot,
    direct, in_person}, watchlist: [{account_id, code, name, month_cents, ytd_cents}],
    reconcile_tasks: [{account_id, name, bank_account_number, lines_to_reconcile,
    first_lines: [{line_date, description, amount_cents}]}]}``"""
    return asdict(dashboard.dashboard(session, date.today()))
