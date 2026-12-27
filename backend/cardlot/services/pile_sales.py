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
from .named_piles import check_pile


@dataclass(frozen=True)
class PileCards:
    count: int
    price_cents: int  # for all of them
    description: str = ""
    pile_id: int | None = None  # a pile with a name (services/named_piles.py)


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
    place_id: int | None = None,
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
        place_id=place_id,
    )
    entry = session.get(JournalEntry, sale.entry_id)
    for cards_sold, item, sold in zip(from_pile, sale.pile_items, taken, strict=True):
        item.pile_id = cards_sold.pile_id  # where they go back to after a refund
        low_value_cards.sold_by_count(
            session,
            user,
            entry=entry,
            cards=sold.count,
            cost_cents=sold.cost_cents,
            note=reference,
            pile_id=cards_sold.pile_id,
        )
    return sale


def _take(session: Session, from_pile: Sequence[PileCards]) -> list[sales.SoldFromPile]:
    piles: dict[int | None, low_value_cards.Pool] = {}
    taken = []
    for cards in from_pile:
        if cards.count < 1:
            raise BookkeepingError("Say how many low-value cards were sold.")
        if cards.price_cents <= 0:
            raise BookkeepingError("Say what the low-value cards were sold for.")
        pile = check_pile(session, cards.pile_id)
        left = piles.get(cards.pile_id) or low_value_cards.pool(session, pile_id=cards.pile_id)
        if cards.count > left.cards:
            raise BookkeepingError(f"Only {left.cards:,} low-value cards are left. Count the pile if there are more.")
        cost = left.cost_of(cards.count)
        piles[cards.pile_id] = low_value_cards.Pool(left.cards - cards.count, left.cost_cents - cost)
        name = cards.description.strip() or (pile.name if pile else low_value_cards.POOL_DESCRIPTION)
        deal = pile.consignment if pile else None
        taken.append(sales.SoldFromPile(cards.count, name, cards.price_cents, cost, deal))
    return taken
