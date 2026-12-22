"""Sabo's price check: what a card sells for on eBay against what CARDLOT paid, and the price to list it at.

Two sources, so one can stand in for the other: what matching cards sold for, and what they are listed for now. A
real sale counts first. When eBay does not share sold prices, a sold price someone looked up and typed in counts the
same. Prices found on eBay are shown and not kept.
"""

from __future__ import annotations

import enum
import urllib.parse
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any

from ..ebay import NOT_APPROVED, SPORTS_CARD_SINGLES_CATEGORY, EbayClient, EbayError
from ..models import Card
from ..money import Cents, to_cents
from .card_details import price_facts
from .card_match import CardFacts, same_card, search_words
from .cards import cost_per_card_cents

# Jesse's rule: sell when we paid at least this much less than what the card goes for.
SELL_WHEN_PAID_PERCENT_LESS = 35
# eBay's lowest fixed price.
LOWEST_PRICE_CENTS = 99
MAX_CARDS_PER_CHECK = 50
SEARCHES_AT_ONCE = 8


class SourceState(enum.StrEnum):
    """Whether a source could be read this time."""

    READY = "ready"
    NOT_CONNECTED = "not_connected"  # no eBay keys on the server
    NOT_APPROVED = "not_approved"  # eBay has not opened this to our keys
    FAILED = "failed"


class Basis(enum.StrEnum):
    """Which price the advice rests on."""

    SOLD = "sold"
    SEEN = "seen"
    LISTED = "listed"
    NONE = "none"


@dataclass(frozen=True)
class EbayPrice:
    """One listing on eBay that matches the card."""

    price_cents: Cents
    title: str
    url: str
    sold_on: str  # YYYY-MM-DD, or "" for a card that is still for sale


@dataclass(frozen=True)
class SourceResult:
    state: SourceState
    match: EbayPrice | None = None
    error: str = ""


@dataclass(frozen=True)
class PriceCheck:
    card_id: int
    sold: EbayPrice | None
    listed: EbayPrice | None
    seen_sold_price_cents: Cents | None
    basis: Basis
    market_cents: Cents | None
    paid_percent_less: int | None
    sell: bool
    suggested_price_cents: Cents | None
    title_too_vague: bool
    sold_search_url: str


@dataclass(frozen=True)
class CheckResults:
    sold_state: SourceState
    listed_state: SourceState
    error: str
    checks: list[PriceCheck]


def check_prices(ebay: EbayClient | None, cards: list[Card]) -> CheckResults:
    """Look every card up in both sources. A source that fails never hides what the other one found."""
    facts = [price_facts(card) for card in cards]
    with ThreadPoolExecutor(SEARCHES_AT_ONCE) as pool:
        sold = list(pool.map(lambda each: _last_sold(ebay, each), facts))
        listed = list(pool.map(lambda each: _cheapest_listed(ebay, each), facts))
    checks = [advise(card, *found) for card, *found in zip(cards, facts, sold, listed, strict=True)]
    errors = [result.error for result in (*sold, *listed) if result.state == SourceState.FAILED]
    return CheckResults(_overall(sold), _overall(listed), errors[0] if errors else "", checks)


def advise(card: Card, facts: CardFacts, sold: SourceResult, listed: SourceResult) -> PriceCheck:
    basis, market = _market_price(card, sold.match, listed.match)
    paid = cost_per_card_cents(card)
    return PriceCheck(
        card_id=card.id,
        sold=sold.match,
        listed=listed.match,
        seen_sold_price_cents=card.seen_sold_price_cents,
        basis=basis,
        market_cents=market,
        paid_percent_less=None if market is None else (market - paid) * 100 // market,
        sell=market is not None and paid * 100 <= market * (100 - SELL_WHEN_PAID_PERCENT_LESS),
        suggested_price_cents=None if market is None else suggested_price(market),
        title_too_vague=not facts.clear_enough,
        sold_search_url=_sold_search_url(card, facts),
    )


def suggested_price(market_cents: Cents) -> Cents:
    """The highest price ending in .99 that is not above the market."""
    return max(LOWEST_PRICE_CENTS, (market_cents + 1) // 100 * 100 - 1)


def _market_price(card: Card, sold: EbayPrice | None, listed: EbayPrice | None) -> tuple[Basis, Cents | None]:
    if sold:
        return Basis.SOLD, sold.price_cents
    if card.seen_sold_price_cents:
        return Basis.SEEN, card.seen_sold_price_cents
    if listed:
        return Basis.LISTED, listed.price_cents
    return Basis.NONE, None


def _last_sold(ebay: EbayClient | None, facts: CardFacts) -> SourceResult:
    def newest(client: EbayClient) -> EbayPrice | None:
        matches = _matches(client.recently_sold(search_words(facts)), facts, "lastSoldPrice")
        return max(matches, key=lambda match: match.sold_on, default=None)

    return _look_up(ebay, facts, newest)


def _cheapest_listed(ebay: EbayClient | None, facts: CardFacts) -> SourceResult:
    """The cheapest, because a buyer picks that one first and many asking prices never sell."""

    def cheapest(client: EbayClient) -> EbayPrice | None:
        matches = _matches(client.listed_now(search_words(facts)), facts, "price")
        return min(matches, key=lambda match: match.price_cents, default=None)

    return _look_up(ebay, facts, cheapest)


def _look_up(ebay: EbayClient | None, facts: CardFacts, find: Callable[[EbayClient], EbayPrice | None]) -> SourceResult:
    if ebay is None:
        return SourceResult(SourceState.NOT_CONNECTED)
    if not facts.clear_enough:
        return SourceResult(SourceState.READY)
    try:
        return SourceResult(SourceState.READY, find(ebay))
    except EbayError as error:
        if error.code == NOT_APPROVED:
            return SourceResult(SourceState.NOT_APPROVED)
        return SourceResult(SourceState.FAILED, error=str(error))


def _matches(items: list[dict[str, Any]], facts: CardFacts, price_field: str) -> list[EbayPrice]:
    found = []
    for item in items:
        price = item.get(price_field) or {}
        # A listing with several cards to pick from shows only its cheapest card's price.
        if item.get("itemGroupType") or price.get("currency") != "USD" or not same_card(facts, item.get("title", "")):
            continue
        cents = to_cents(price["value"])
        if cents > 0:
            sold_on = (item.get("lastSoldDate") or "")[:10]
            found.append(EbayPrice(cents, item["title"], item.get("itemWebUrl", ""), sold_on))
    return found


def _overall(results: list[SourceResult]) -> SourceState:
    """The worst state any card met."""
    states = {result.state for result in results}
    order = (SourceState.NOT_CONNECTED, SourceState.NOT_APPROVED, SourceState.FAILED)
    return next((state for state in order if state in states), SourceState.READY)


def _sold_search_url(card: Card, facts: CardFacts) -> str:
    """eBay's own page of sold listings for this card, for a person to look at."""
    words = search_words(facts) if facts.clear_enough else card.description
    query = {"_nkw": words, "_sacat": SPORTS_CARD_SINGLES_CATEGORY, "LH_Sold": "1", "LH_Complete": "1", "_sop": "13"}
    return f"https://www.ebay.com/sch/i.html?{urllib.parse.urlencode(query)}"
