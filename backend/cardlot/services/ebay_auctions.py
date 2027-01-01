"""What became of an auction once its time is over (#477). A sale comes in with the orders, as any eBay sale does. An
auction that nobody won may stay up at a fixed price (eBay's createOffer, ``listingDuration``), or it is over, and then
its card is back on Hold. Either way someone is told. Nothing is changed on eBay here."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..ebay import EbayClient
from ..models import Card, CardStatus, EbayListing, utcnow
from . import ebay_account, ebay_terms, notifications
from .ebay_ending import is_live_offer

# eBay needs a moment to close an auction and make the winner's order.
TIME_TO_CLOSE = timedelta(minutes=10)


def look_at_ended(session: Session, ebay: EbayClient) -> None:
    """Ask eBay about each auction whose time is over, until it says how it ended."""
    query = (
        select(Card, EbayListing)
        .join(EbayListing, EbayListing.ebay_item_id == Card.ebay_item_id)
        .where(
            Card.status == CardStatus.LISTED,
            Card.ebay_order_id == "",
            Card.ebay_offer_id != "",
            EbayListing.is_auction,
            EbayListing.over_at.is_(None),
            EbayListing.ends_at < utcnow() - TIME_TO_CLOSE,
        )
    )
    ended = session.execute(query).all()
    if not ended:
        return
    token = ebay_account.seller_token(session, ebay)
    # eBay is asked first and everything is saved after, so a slow answer never holds the database.
    offers = [(card, row, ebay.offer(token, card.ebay_offer_id)) for card, row in ended]
    for card, row, offer in offers:
        session.refresh(card)
        if card.status == CardStatus.LISTED and not card.ebay_order_id:
            _note_end(session, card, row, offer)
    session.flush()


def _note_end(session: Session, card: Card, row: EbayListing, offer: dict[str, Any]) -> None:
    if is_live_offer(offer):
        if ebay_terms.is_auction_offer(offer):
            return  # eBay hasn't closed it yet
        row.is_auction, row.ends_at = False, None
        card.listed_price_cents = ebay_terms.price_of(offer)
        notifications.auction_without_buyer(session, card.serial, still_for_sale=True)
        return
    row.over_at = utcnow()
    if int((offer.get("listing") or {}).get("soldQuantity") or 0) > 0:
        return  # its order locks the card
    card.status, card.listed_date = CardStatus.HOLD, None
    card.ebay_item_id = card.ebay_offer_id = ""  # so it can be listed again
    audit.log(session, None, "ebay.auction_unsold", "card", card.id, f"{card.serial}, item {row.ebay_item_id}")
    notifications.auction_without_buyer(session, card.serial, still_for_sale=False)
