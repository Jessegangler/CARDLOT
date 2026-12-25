"""What the low-value cards really sell for, each. It says whether bulk is worth keeping, and what is left of a lot may
still bring in.

Without a ``pile_id`` it is about the low-value cards in no named pile (services/named_piles.py)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus, LowValueMove, LowValueMoveKind, Sale, SaleItem, SaleItemOutcome, SalePileItem
from .lot_shares import standing

# After this long without a sale or a binder, the pile is worth a look: maybe sell it as one bulk lot.
SLOW_DAYS = 90
MOVED_ON = (LowValueMoveKind.SOLD, LowValueMoveKind.BINDER, LowValueMoveKind.GIVEAWAY, LowValueMoveKind.CARD)


@dataclass(frozen=True)
class MonthSold:
    month: str  # 2026-12
    cards: int
    price_cents: int  # without tax and refunds, before any selling fees


def sold_by_month(session: Session, pile_id: int | None = None) -> list[MonthSold]:
    """Cards sold by count and in binders, the oldest month first. Cards that came back are left out."""
    months: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for day, cards, price_cents in _sold(session, pile_id):
        month = months[f"{day:%Y-%m}"]
        month[0] += cards
        month[1] += price_cents
    return [MonthSold(month, *figures) for month, figures in sorted(months.items())]


def worth_cents(months: list[MonthSold], cards: int) -> int | None:
    """What this many low-value cards bring in at the average price so far. None while none were sold."""
    sold = sum(month.cards for month in months)
    return round(cards * sum(month.price_cents for month in months) / sold) if sold else None


def idle_since(session: Session, today: date, pile_id: int | None = None) -> date | None:
    """The last day cards left the pile to be sold or given away, when that is too long ago. Before the first time, the
    day the pile began."""
    columns = select(LowValueMove.move_date, LowValueMove.kind, LowValueMove.cards)
    moves = session.execute(standing(columns).where(LowValueMove.pile_id == pile_id)).all()
    if sum(move.cards for move in moves) <= 0:
        return None
    out = [move.move_date for move in moves if move.kind in MOVED_ON]
    last = max(out) if out else min(move.move_date for move in moves)
    return last if last <= today - timedelta(days=SLOW_DAYS) else None


def old_binders(session: Session, today: date, pile_id: int | None = None) -> list[Card]:
    """Binders that are still here long after they were made."""
    made = LowValueMove.move_date <= today - timedelta(days=SLOW_DAYS)
    unsold = Card.status.in_((CardStatus.HOLD, CardStatus.LISTED))
    binders = select(Card).join(LowValueMove, LowValueMove.card_id == Card.id).where(LowValueMove.pile_id == pile_id)
    return list(
        session.scalars(binders.where(LowValueMove.kind == LowValueMoveKind.BINDER, made, unsold).order_by(Card.id))
    )


def _sold(session: Session, pile_id: int | None) -> Iterator[tuple[date, int, int]]:
    by_count = select(Sale.sale_date, SalePileItem).join(SalePileItem, SalePileItem.sale_id == Sale.id)
    for day, item in session.execute(by_count.where(SalePileItem.pile_id == pile_id)):
        if item.returned < item.count:
            yield day, item.count - item.returned, item.price_cents - item.refunded_cents
    binders = session.execute(
        select(Sale.sale_date, LowValueMove.cards, SaleItem.price_cents - SaleItem.refunded_cents)
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .join(LowValueMove, LowValueMove.card_id == SaleItem.card_id)
        .where(LowValueMove.pile_id == pile_id)
        .where(LowValueMove.kind == LowValueMoveKind.BINDER, SaleItem.outcome == SaleItemOutcome.SOLD)
    )
    for day, cards, price_cents in binders:
        yield day, -cards, price_cents
