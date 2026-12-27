"""The day a payout really came in at the bank (#494). Its entries are dated then (B10 A, cash basis).

As long as the bank doesn't show the deposit, it is expected one day after the payout date (B7 D). A payout that is
posted by then keeps that day: what is in the books doesn't change by itself."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FeedLine, FeedLineStatus, Payout
from . import accounts as acct

DEPOSIT_LAG = timedelta(days=1)

# The bank line that is this payout's deposit, or None while that isn't certain.
FindDeposit = Callable[[Session, Payout], FeedLine | None]


def open_deposits(session: Session, payout: Payout) -> list[FeedLine]:
    """The unmatched lines of the payout's amount on the business's own bank account, oldest first."""
    return list(
        session.scalars(
            select(FeedLine)
            .where(
                FeedLine.account_id == acct.find_account_id(session, acct.BUSINESS_BANK),
                FeedLine.status == FeedLineStatus.UNMATCHED,
                FeedLine.amount_cents == payout.net_cents,
            )
            .order_by(FeedLine.line_date, FeedLine.id)
        )
    )


def named_in(payout: Payout, lines: list[FeedLine]) -> list[FeedLine]:
    """Those whose text has the payout's ID."""
    return [line for line in lines if payout.payout_ref.upper() in line.description.upper()]


def named_deposit(session: Session, payout: Payout) -> FeedLine | None:
    named = named_in(payout, open_deposits(session, payout))
    return named[0] if len(named) == 1 else None


def date_by_bank(session: Session, payout: Payout, find_deposit: FindDeposit = named_deposit) -> None:
    """Before the payout's entries are made or posted."""
    deposit = find_deposit(session, payout)
    if deposit is not None:
        payout.deposit_date = deposit.line_date
