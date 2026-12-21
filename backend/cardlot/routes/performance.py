"""The Performance tab: /api/performance (work plan item 7). See services/performance.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..services import performance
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
    if date_from > date_to:
        raise BookkeepingError("The start date is after the end date.")
    return [asdict(row) for row in performance.purchases_summary(session, date_from, date_to, period)]
