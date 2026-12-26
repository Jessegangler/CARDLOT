"""Prices at a show table (#153): whether to buy a card at what they ask, and what to ask and take for our own.

A person decides; nothing is saved. What a card goes for comes only from our own sales away from eBay (price_check.py,
#265): eBay's agreement forbids advice from its prices.
"""

from __future__ import annotations

import enum
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from ..models import Card
from ..money import Cents
from . import business, price_check
from .card_details import price_facts
from .card_match import read_title
from .cards import cost_per_card_cents
from .price_check import OwnSale

# Buying: of what a card goes for, this part is for fees and this part for us, and packing it costs something.
FEES_PERCENT = 15
MARGIN_PERCENT = 30
SUPPLIES_CENTS = 75
# Asking up to this much more than we would pay is worth an offer.
COUNTER_PERCENT_OVER = 30
# Selling at the table has no fees and no postage. The lowest price leaves us this part of it.
LOWEST_KEEPS_PERCENT = 20


class Verdict(enum.StrEnum):
    BUY = "buy"
    COUNTER = "counter"
    PASS = "pass"
    UNKNOWN = "unknown"  # no sale of ours to go by


@dataclass(frozen=True)
class BuyCheck:
    verdict: Verdict
    own_sale: OwnSale | None
    most_to_pay_cents: Cents | None
    title_too_vague: bool
    listed_search_url: str  # eBay's own pages, for a person to look at
    sold_search_url: str


@dataclass(frozen=True)
class TablePrice:
    """``lowest_cents``: null when we don't know what it cost, or it is someone else's without a lowest price."""

    card_id: int
    own_sale: OwnSale | None
    asking_cents: Cents | None
    lowest_cents: Cents | None


def check_buy(session: Session, title: str, asked_cents: Cents, today: date | None = None) -> BuyCheck:
    facts = read_title(title)
    own = price_check.recent_own_sales(session, today or business.today(session)).newest(facts)
    most = most_to_pay(own.price_cents) if own else None
    return BuyCheck(
        verdict=_verdict(asked_cents, most),
        own_sale=own,
        most_to_pay_cents=most,
        title_too_vague=not facts.clear_enough,
        listed_search_url=price_check.search_url(title, facts, sold=False),
        sold_search_url=price_check.search_url(title, facts, sold=True),
    )


def most_to_pay(market_cents: Cents) -> Cents:
    return max(0, market_cents * (100 - FEES_PERCENT - MARGIN_PERCENT) // 100 - SUPPLIES_CENTS)


def _verdict(asked: Cents, most: Cents | None) -> Verdict:
    if most is None:
        return Verdict.UNKNOWN
    if asked <= most:
        return Verdict.BUY
    return Verdict.COUNTER if asked * 100 <= most * (100 + COUNTER_PERCENT_OVER) else Verdict.PASS


def table_prices(session: Session, cards: Sequence[Card], today: date | None = None) -> list[TablePrice]:
    """What to ask for each card at a show, and the lowest to take, both before sales tax. Without a sale of ours to go
    by there is only the lowest price."""
    own_sales = price_check.recent_own_sales(session, today or business.today(session))
    prices = []
    for card in cards:
        own, lowest = own_sales.newest(price_facts(card), besides=card.id), lowest_price(card)
        asking = max(price_check.suggested_price(own.price_cents), lowest or 0) if own else None
        prices.append(TablePrice(card.id, own, asking, lowest))
    return prices


def lowest_price(card: Card) -> Cents | None:
    if card.lowest_price_cents is not None:
        return card.lowest_price_cents  # agreed for a consigned card
    paid = cost_per_card_cents(card)
    if card.is_someone_elses or not paid:
        return None
    return -(-paid * 100 // (100 - LOWEST_KEEPS_PERCENT))  # rounded up
