"""What a worker who gets a part of their sales has earned (#434). A report to pay from: it books and pays nothing.

A sale is the worker's when it was saved with their own login, so a card show needs everybody on their own login too.
Sales that come in by themselves, such as eBay's, are nobody's.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    EntryStatus,
    JournalEntry,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
    WaitingSale,
    Worker,
)

BASIS_POINTS = 10_000


@dataclass(frozen=True)
class Commission:
    """``sold_cents``: the prices after refunds, without tax and shipping. Of somebody else's cards only our part."""

    worker: Worker
    sales: int
    sold_cents: int

    @property
    def earned_cents(self) -> int:
        share = Decimal(max(self.sold_cents, 0)) * self.worker.commission_basis_points / BASIS_POINTS
        return int(share.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def commissions(session: Session, first: date, last: date) -> list[Commission]:
    """Everybody with a commission, for the sales between the two days that are posted. The refunds are those until
    now, so a refund later on makes the month of the sale smaller."""
    workers = list(session.scalars(select(Worker).where(Worker.commission_basis_points > 0).order_by(Worker.name)))
    sold = _sold(session, [worker.user_id for worker in workers if worker.user_id is not None], first, last)
    found = []
    for worker in workers:
        theirs = sold.get(worker.user_id, {})
        found.append(Commission(worker, len(theirs), sum(theirs.values())))
    return found


def _sold(session: Session, user_ids: list[int], first: date, last: date) -> dict[int, dict[int, int]]:
    """By login, what each of their sales brought in."""
    # An invoice is the sale of who wrote it, and not of who saw the money come in.
    seller = func.coalesce(WaitingSale.created_by_id, JournalEntry.created_by_id)
    found: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for line, kept in ((SaleItem, SaleItem.outcome == SaleItemOutcome.SOLD), (SalePileItem, True)):
        ours = line.price_cents - line.refunded_cents - line.owner_cents
        lines = (
            select(seller, Sale.id, ours)
            .select_from(line)
            .join(Sale, Sale.id == line.sale_id)
            .join(JournalEntry, JournalEntry.id == Sale.entry_id)
            .outerjoin(WaitingSale, WaitingSale.paid_sale_id == Sale.id)
            .where(
                kept,
                seller.in_(user_ids),
                Sale.sale_date.between(first, last),
                JournalEntry.status != EntryStatus.DRAFT,
                JournalEntry.reversed_by_entry_id.is_(None),
            )
        )
        for user_id, sale_id, cents in session.execute(lines):
            found[user_id][sale_id] += cents
    return found
