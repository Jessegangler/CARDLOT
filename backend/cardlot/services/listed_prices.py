"""Listed cards whose price needs a look (#265, part 2): asking too little or too much against what the card is worth,
and those with no sale of ours to compare with. What a card is worth comes from price_check.py alone, so never from
eBay. Sabo only points them out: a person changes a price, in Inventory or on the card's page."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus
from . import ebay_terms
from .card_details import price_facts
from .price_check import OwnSale, ebay_pages, recent_own_sales
from .sabo_watches import is_too_high, is_too_low, number_of

# The rest is only counted: nobody reads thousands of rows, and sending them all is slow (#480).
NOTHING_TO_COMPARE_SHOWN = 25


@dataclass(frozen=True)
class ListedPrice:
    id: int
    serial: str
    description: str
    price_cents: int | None  # what we ask
    worth_cents: int | None  # our newest sale of the same card away from eBay
    sold_where: str  # "on Whatnot"
    sold_on: str  # YYYY-MM-DD
    listed_search_url: str  # eBay's own pages, for a person to look at
    sold_search_url: str


@dataclass(frozen=True)
class ListedPrices:
    too_low: list[ListedPrice]
    too_high: list[ListedPrice]
    nothing_to_compare: list[ListedPrice]  # the most expensive ones first, at most NOTHING_TO_COMPARE_SHOWN
    nothing_to_compare_count: int  # all of them


def listed_prices(session: Session, today: date) -> ListedPrices:
    """Too low and too high are exactly the cards Sabo's two watches mean, with their numbers as set."""
    listed = session.scalars(
        select(Card).where(Card.status == CardStatus.LISTED, ~Card.is_someone_elses).order_by(Card.serial)
    ).all()
    in_auction = ebay_terms.auction_cards(session)  # bidders set that price
    listed = [card for card in listed if card.id not in in_auction]
    if not listed:
        return ListedPrices([], [], [], 0)
    own_sales = recent_own_sales(session, today)
    low, high = (number_of(session, watch) for watch in ("listed_too_low", "listed_too_high"))
    too_low, too_high, unknown = [], [], []
    for card in listed:
        own = own_sales.newest(price_facts(card), besides=card.id)
        if own is None:
            unknown.append(card)
            continue
        if is_too_low(card.listed_price_cents, own.price_cents, low):
            too_low.append(_row(card, own))
        if is_too_high(card.listed_price_cents, own.price_cents, high):
            too_high.append(_row(card, own))
    unknown.sort(key=lambda card: -(card.listed_price_cents or 0))
    shown = [_row(card, None) for card in unknown[:NOTHING_TO_COMPARE_SHOWN]]
    return ListedPrices(too_low, too_high, shown, len(unknown))


def _row(card: Card, own: OwnSale | None) -> ListedPrice:
    for_sale_now, sold = ebay_pages(card)
    return ListedPrice(
        card.id,
        card.serial,
        card.description,
        card.listed_price_cents,
        own.price_cents if own else None,
        own.where if own else "",
        own.sold_on if own else "",
        for_sale_now,
        sold,
    )
