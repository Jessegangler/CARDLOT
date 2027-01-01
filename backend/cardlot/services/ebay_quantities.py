"""Several of the same card in one eBay listing (#477): how many eBay may still sell.

The cards are one group, and eBay counts down by itself as it sells. When one leaves another way, eBay must not offer
more than are left here. eBay may have sold some that CARDLOT hasn't heard of yet, so those count as gone too: too few
on eBay does no harm, one too many is sold twice.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..models import Card, CardStatus, EbayListing
from . import ebay_group_orders, ebay_terms


def copies_left(session: Session, card: Card) -> int:
    """Without the ones that eBay's buyers wait for."""
    if card.ebay_order_id:
        return 0
    return card.group_count - ebay_group_orders.waiting(session, card)


def listing_of_group(session: Session, card: Card) -> EbayListing | None:
    """The listing CARDLOT made for this group, also when one card is left of it. None for a card listed by itself, or
    for a listing it knows nothing about."""
    row = ebay_terms.of_item(session, card.ebay_item_id) if card.ebay_item_id else None
    return row if row is not None and (card.group_count > 1 or row.quantity > 1) else None


def still_to_sell(session: Session, card: Card, row: EbayListing, offer: dict[str, Any]) -> int:
    """How many eBay may offer from now on: never more than it does already."""
    not_heard_of = max(0, ebay_terms.sold_count(offer) - row.sold_seen)
    return max(0, min(offer["availableQuantity"], copies_left(session, card) - not_heard_of))


def sold(session: Session, card: Card, count: int) -> None:
    """An order for the group came in. When that was all we put up, the rest is on Hold and can be listed again."""
    row = listing_of_group(session, card)
    if row is None:
        return
    row.sold_seen += count
    if row.sold_seen >= row.quantity and card.status == CardStatus.LISTED:
        card.status = CardStatus.HOLD


def order_cancelled(session: Session, card: Card, count: int) -> None:
    """eBay may put them up again, so the group counts as Listed until a person says otherwise."""
    row = listing_of_group(session, card)
    if row is None:
        return
    row.sold_seen = max(0, row.sold_seen - count)
    if card.status == CardStatus.HOLD and row.over_at is None:
        card.status = CardStatus.LISTED
