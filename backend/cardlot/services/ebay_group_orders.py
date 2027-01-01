"""Cards out of a group that eBay sold and that wait for the payout (#476).

A single card is locked for its order on the card itself (``Card.ebay_order_id``). A group can't be: eBay bought two of
ten, and the other eight may still go. So the order is kept here with its number of cards, until the payout takes them
out or the order is cancelled.
"""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Card, EbayGroupOrder


def waiting(session: Session, card: Card) -> int:
    """How many cards of the group belong to an eBay buyer already."""
    return session.scalar(select(func.sum(EbayGroupOrder.count)).where(EbayGroupOrder.card_id == card.id)) or 0


def is_known(session: Session, card: Card, order_id: str) -> bool:
    return session.scalars(_rows(order_id).where(EbayGroupOrder.card_id == card.id)).first() is not None


def keep(session: Session, card: Card, order_id: str, count: int) -> int:
    """Keep ``count`` cards of the group for this order. Gives back how many of them aren't here any more."""
    left = card.group_count - waiting(session, card)
    session.add(EbayGroupOrder(card_id=card.id, ebay_order_id=order_id, count=count))
    session.flush()
    return max(count - left, 0)


def cancelled(session: Session, order_id: str) -> list[tuple[Card, int]]:
    """The order is off: its cards can be sold again. Gives back their groups, and how many of each."""
    rows = session.scalars(_rows(order_id)).all()
    cards = [(row.card, row.count) for row in rows]
    for row in rows:
        session.delete(row)
    session.flush()
    return cards


def taken_out(session: Session, card: Card, order_id: str) -> None:
    """The payout took the cards of this order out of the group, so they don't wait any more."""
    for row in session.scalars(_rows(order_id).where(EbayGroupOrder.card_id == card.id)):
        session.delete(row)
    session.flush()


def _rows(order_id: str):
    return select(EbayGroupOrder).where(EbayGroupOrder.ebay_order_id == order_id)
