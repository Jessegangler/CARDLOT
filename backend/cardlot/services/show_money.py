"""One notice about Venmo, Zelle and PayPal payments of a card show that never came (#273)."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import CardShow, FeedLine, FeedLineStatus, utcnow
from . import notifications
from .accounts import PaymentMethod, payment_account_id
from .card_shows import sale_total_cents, standing_sales
from .feeds import SAME_AMOUNT_WINDOW
from .show_posting import is_booked
from .show_results import unconfirmed_sales

QUIET_FOR = timedelta(days=7)


def notice_missing_money(session: Session) -> None:
    """Each booked show is looked at once: when the lines from the bank, PayPal or Venmo go a week past it. Before
    that, or without any lines, nobody can tell whether the money came."""
    not_checked = select(CardShow).where(CardShow.closed_at.is_not(None), CardShow.money_checked_at.is_(None))
    for show in session.scalars(not_checked).all():
        if not is_booked(session, show):
            continue
        amounts: dict[int, Counter[int]] = {}
        for sale in unconfirmed_sales(session, standing_sales(show)):
            account_id = payment_account_id(session, PaymentMethod(sale.payment_method))
            amounts.setdefault(account_id, Counter())[sale_total_cents(sale)] += 1
        if not all(_lines_reach(session, account_id, show) for account_id in amounts):
            continue
        missing = Counter()
        for account_id, expected in amounts.items():
            missing += expected - _came_in(session, account_id, show)
        if missing:
            cents = sum(amount * count for amount, count in missing.items())
            notifications.show_money_missing(session, show.name, missing.total(), cents)
        show.money_checked_at = utcnow()


def _lines_reach(session: Session, account_id: int, show: CardShow) -> bool:
    newest = session.scalar(select(func.max(FeedLine.line_date)).where(FeedLine.account_id == account_id))
    return newest is not None and newest >= show.show_date + QUIET_FOR


def _came_in(session: Session, account_id: int, show: CardShow) -> Counter[int]:
    """Amounts that did come, and only wait to be matched on Reconcile."""
    lines = select(FeedLine.amount_cents).where(
        FeedLine.account_id == account_id,
        FeedLine.status == FeedLineStatus.UNMATCHED,
        FeedLine.line_date.between(show.show_date - SAME_AMOUNT_WINDOW, show.show_date + QUIET_FOR),
    )
    return Counter(session.scalars(lines))
