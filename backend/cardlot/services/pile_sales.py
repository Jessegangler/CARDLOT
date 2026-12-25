"""Selling low-value cards by count outside an event, such as 5 cards for $10 in a DM (flowchart B4 A)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import JournalEntry, Sale, User
from ..permissions import Permission, require
from . import accounts as acct
from . import low_value_cards, sales


@dataclass(frozen=True)
class PileCards:
    count: int
    price_cents: int  # for all of them
    description: str = ""


def record_direct_sale(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    cards: list[sales.SoldCard],
    from_pile: Sequence[PileCards],
    payment_method: acct.PaymentMethod,
    buyer_state: str,
    shipping_cents: int = 0,
    buyer_id: int | None = None,
    post_now: bool = False,
    fee_cents: int | None = None,
) -> Sale:
    """A direct sale of logged cards, cards from the pile, or both. At an event the buyer is standing there, so more
    than the pile holds can be sold. Here nobody is waiting, so the count has to be right first."""
    require(user, "record sales", Permission.SELL)
    taken = _take(session, from_pile)
    sale = sales.record_direct_sale(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        cards=cards,
        from_pile=taken,
        payment_method=payment_method,
        buyer_state=buyer_state,
        shipping_cents=shipping_cents,
        buyer_id=buyer_id,
        post_now=post_now,
        fee_cents=fee_cents,
    )
    entry = session.get(JournalEntry, sale.entry_id)
    for sold in taken:
        low_value_cards.sold_by_count(
            session, user, entry=entry, cards=sold.count, cost_cents=sold.cost_cents, note=reference
        )
    return sale


def _take(session: Session, from_pile: Sequence[PileCards]) -> list[sales.SoldFromPile]:
    left, taken = low_value_cards.pool(session), []
    for cards in from_pile:
        if cards.count < 1:
            raise BookkeepingError("Say how many low-value cards were sold.")
        if cards.price_cents <= 0:
            raise BookkeepingError("Say what the low-value cards were sold for.")
        if cards.count > left.cards:
            raise BookkeepingError(f"Only {left.cards:,} low-value cards are left. Count the pile if there are more.")
        cost = left.cost_of(cards.count)
        left = low_value_cards.Pool(left.cards - cards.count, left.cost_cents - cost)
        name = cards.description.strip() or low_value_cards.POOL_DESCRIPTION
        taken.append(sales.SoldFromPile(cards.count, name, cards.price_cents, cost))
    return taken
