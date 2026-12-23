"""Listed cards whose price needs a look (#265, part 2): asking too little or too much against what the card is worth,
and those with no sale of ours to compare with. What a card is worth comes from price_check.py alone, so never from
eBay. Sabo only points them out: a person changes a price, in Inventory or on the card's page."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus
from .price_check import PriceCheck, check_prices
from .sabo_watches import card_ids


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
    nothing_to_compare: list[ListedPrice]  # the most expensive first


def listed_prices(session: Session, today: date) -> ListedPrices:
    """Too low and too high are exactly the cards Sabo's two watches mean, with their numbers as set."""
    listed = [
        card
        for card in session.scalars(select(Card).where(Card.status == CardStatus.LISTED).order_by(Card.serial))
        if not card.is_someone_elses
    ]
    if not listed:
        return ListedPrices([], [], [])
    checks = {check.card_id: check for check in check_prices(session, None, listed, today).checks}
    rows = {card.id: _row(card, checks[card.id]) for card in listed}
    low, high = (set(card_ids(session, watch, today)) for watch in ("listed_too_low", "listed_too_high"))
    unknown = [row for row in rows.values() if row.worth_cents is None]
    return ListedPrices(
        [row for row in rows.values() if row.id in low],
        [row for row in rows.values() if row.id in high],
        sorted(unknown, key=lambda row: -(row.price_cents or 0)),
    )


def _row(card: Card, check: PriceCheck) -> ListedPrice:
    own = check.own_sale
    return ListedPrice(
        card.id,
        card.serial,
        card.description,
        card.listed_price_cents,
        check.market_cents,
        own.where if own else "",
        own.sold_on if own else "",
        check.listed_search_url,
        check.sold_search_url,
    )
