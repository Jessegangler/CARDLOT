"""The Performance tab: /api/performance (work plan item 7). See services/performance.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..services import performance
from ..services.completed_sales import completed_sales
from ..services.performance import PeriodLength

router = APIRouter(prefix="/api/performance", tags=["performance"])


@router.get("/purchases")
def purchases_summary(
    session: DbSession,
    _user: CurrentUser,
    date_from: date,
    date_to: date,
    period: PeriodLength = PeriodLength.MONTH,
) -> list[dict]:
    """Money spent on cards and collections: ``[{period, vendor_id, vendor, channel, purchases, cards,
    cards_cents, shipping_cents, sales_tax_cents, total_cents}]``, one row per period, vendor and channel."""
    _check_range(date_from, date_to)
    return [asdict(row) for row in performance.purchases_summary(session, date_from, date_to, period)]


@router.get("/sales")
def sales_list(session: DbSession, _user: CurrentUser, date_from: date, date_to: date) -> list[dict]:
    """Every card sold and kept sold, oldest first: ``[{card_id, serial, description, sport, lot, channel, sold_date,
    price_cents, net_cents, fees_known, cost_cents, profit_cents, days_to_sell}]``. ``channel`` is
    ``unknown`` for a sale that came in with the inventory sheet, and ``net_cents`` is the price when the fees are not
    known."""
    _check_range(date_from, date_to)
    return [asdict(sale) for sale in completed_sales(session, date_from, date_to)]


@router.get("/expenses")
def expenses_by_month(session: DbSession, _user: CurrentUser, date_from: date, date_to: date) -> list[dict]:
    """Booked fees and expenses: ``[{month, account_id, code, name, amount_cents}]``, one row per month and expense
    account. The cost of the cards sold is not in it."""
    _check_range(date_from, date_to)
    return [asdict(row) for row in performance.expenses_by_month(session, date_from, date_to)]


@router.get("/data-check")
def get_data_check(session: DbSession, _user: CurrentUser) -> dict:
    """What there is to work with: ``{cards, sold_without_sale, booked_expenses, booked_purchases}``."""
    return asdict(performance.data_check(session))


def _check_range(date_from: date, date_to: date) -> None:
    if date_from > date_to:
        raise BookkeepingError("The start date is after the end date.")
