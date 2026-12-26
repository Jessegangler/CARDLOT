"""Sabo's price check: what a card is worth against what CARDLOT paid, and a price to list it at (#265 part 1).

eBay's API agreement forbids using its data to suggest prices, so **no advice uses eBay's prices**: not sold ones,
not ones listed now, and not a sold price someone read on eBay and typed in. What a card is worth comes only from our
own sales away from eBay (ALLOWED_CHANNELS): the newest sale of the same card in the last 180 days. With none, Sabo
says so and asks for a price, with links to eBay's own pages for a person to look at.
"""

from __future__ import annotations

import enum
import urllib.parse
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.orm import Session

from ..ebay import SPORTS_CARD_SINGLES_CATEGORY, EbayClient
from ..models import Card, Channel
from ..money import Cents
from . import business
from .card_details import price_facts
from .card_match import CardFacts, read_title, same_card, search_words
from .cards import cost_per_card_cents
from .completed_sales import CompletedSale, completed_sales
from .ebay_kinds import category_of

# Jesse's rule: sell when we paid at least this much less than what the card goes for.
SELL_WHEN_PAID_PERCENT_LESS = 35
# eBay's lowest fixed price.
LOWEST_PRICE_CENTS = 99
MAX_CARDS_PER_CHECK = 50
# The only sales a price may come from: ours, away from eBay. Add one only if eBay agrees in writing (#265).
ALLOWED_CHANNELS = (Channel.WHATNOT, Channel.DIRECT, Channel.IN_PERSON)
OWN_SALES_DAYS = 180
CHANNEL_WORDS = {"whatnot": "on Whatnot", "direct": "by DM", "in_person": "in person or at a card show"}


class SourceState(enum.StrEnum):
    """Kept for the screen: eBay's prices are never used for advice now (#265)."""

    READY = "ready"
    NOT_CONNECTED = "not_connected"
    NOT_APPROVED = "not_approved"
    FAILED = "failed"
    NOT_USED = "not_used"


class Basis(enum.StrEnum):
    """Which price the advice rests on."""

    OWN_SALE = "own_sale"
    NONE = "none"


@dataclass(frozen=True)
class OwnSale:
    """Our newest sale of the same card away from eBay."""

    price_cents: Cents
    where: str  # "on Whatnot", "at a card show"...
    sold_on: str  # YYYY-MM-DD
    title: str


@dataclass(frozen=True)
class PriceCheck:
    card_id: int
    sold: None  # eBay's prices are no longer read (#265); kept so older screens don't break
    listed: None
    seen_sold_price_cents: Cents | None  # shown and kept, never used for advice
    basis: Basis
    own_sale: OwnSale | None
    market_cents: Cents | None
    paid_percent_less: int | None
    sell: bool
    suggested_price_cents: Cents | None
    reason: str  # "Suggested $39.99. We sold this card for $40.00 on Whatnot on 2026-11-03.", or why there's none
    title_too_vague: bool
    sold_search_url: str  # eBay's own page of sold ones, for a person to look at
    listed_search_url: str  # eBay's own page of ones for sale now


@dataclass(frozen=True)
class CheckResults:
    sold_state: SourceState
    listed_state: SourceState
    error: str
    checks: list[PriceCheck]


def check_prices(
    session: Session, _ebay: EbayClient | None, cards: list[Card], today: date | None = None
) -> CheckResults:
    """Advice for every card from our own sales. eBay is never asked."""
    own_sales = recent_own_sales(session, today or business.today(session))
    checks = []
    for card in cards:
        facts = price_facts(card)
        checks.append(advise(card, facts, own_sales.newest(facts, besides=card.id)))
    return CheckResults(SourceState.NOT_USED, SourceState.NOT_USED, "", checks)


def recent_own_sales(session: Session, today: date) -> OwnSales:
    """The sales a price may come from."""
    allowed = {str(channel) for channel in ALLOWED_CHANNELS}
    sales = completed_sales(session, today - timedelta(days=OWN_SALES_DAYS), today)
    return OwnSales([sale for sale in sales if sale.channel in allowed])


def advise(card: Card, facts: CardFacts, own: OwnSale | None) -> PriceCheck:
    market = own.price_cents if own else None
    paid = cost_per_card_cents(card)
    suggested = None if market is None else suggested_price(market)
    if own and suggested is not None:
        sold_for = f"${own.price_cents / 100:,.2f}"
        reason = f"Suggested ${suggested / 100:,.2f}. We sold this card for {sold_for} {own.where} on {own.sold_on}."
    else:
        reason = "I have no sale to go by. What do you want to ask for it?"
    return PriceCheck(
        card_id=card.id,
        sold=None,
        listed=None,
        seen_sold_price_cents=card.seen_sold_price_cents,
        basis=Basis.OWN_SALE if own else Basis.NONE,
        own_sale=own,
        market_cents=market,
        paid_percent_less=None if market is None else (market - paid) * 100 // market,
        sell=market is not None and paid * 100 <= market * (100 - SELL_WHEN_PAID_PERCENT_LESS),
        suggested_price_cents=suggested,
        reason=reason,
        title_too_vague=not facts.clear_enough,
        sold_search_url=search_url(card.description, facts, sold=True, category_id=category_of(card).id),
        listed_search_url=search_url(card.description, facts, sold=False, category_id=category_of(card).id),
    )


def suggested_price(market_cents: Cents) -> Cents:
    """The highest price ending in .99 that is not above the market."""
    return max(LOWEST_PRICE_CENTS, (market_cents + 1) // 100 * 100 - 1)


def search_url(title: str, facts: CardFacts, *, sold: bool, category_id: str = SPORTS_CARD_SINGLES_CATEGORY) -> str:
    """eBay's own search for this card, for a person to look at. Uses no eBay data, so it works without eBay."""
    words = search_words(facts) if facts.clear_enough else title
    query = {"_nkw": words, "_sacat": category_id}
    if sold:
        query |= {"LH_Sold": "1", "LH_Complete": "1", "_sop": "13"}
    return f"https://www.ebay.com/sch/i.html?{urllib.parse.urlencode(query)}"


def ebay_pages(card: Card) -> tuple[str, str]:
    """eBay's own search for this card: the ones for sale now, and the sold ones."""
    facts = price_facts(card)
    return search_url(card.description, facts, sold=False, category_id=category_of(card).id), search_url(
        card.description, facts, sold=True, category_id=category_of(card).id
    )


class OwnSales:
    """Our sales, each title read once and kept by what must be the same on both cards. Comparing every card with every
    sale took minutes with many of both (#480)."""

    def __init__(self, sales: list[CompletedSale]) -> None:
        self._newest_first: dict[tuple, list[tuple[CompletedSale, CardFacts]]] = defaultdict(list)
        for sale in sorted(sales, key=lambda sale: (sale.sold_date, sale.card_id), reverse=True):
            facts = read_title(sale.description)
            self._newest_first[facts.must_be_equal].append((sale, facts))

    def newest(self, facts: CardFacts, *, besides: int | None = None) -> OwnSale | None:
        """The newest sale of the same card, leaving out the card with the id ``besides``."""
        if not facts.clear_enough:
            return None
        alike = self._newest_first.get(facts.must_be_equal, [])
        newest = next((sale for sale, theirs in alike if sale.card_id != besides and same_card(facts, theirs)), None)
        if newest is None:
            return None
        where = CHANNEL_WORDS.get(newest.channel, newest.channel)
        return OwnSale(newest.price_cents, where, newest.sold_date.isoformat(), newest.description)
