"""One price for several cards at a show, split over them (#233).

The buyer hands over one amount with the sales tax in it. The tax comes out first; the rest is split by what each card
is roughly worth. Cards in the same price range count the same, so they split evenly. The seller can set what the buyer
pays for some of the cards; the others share what is left.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, Figures
from ..models import Card, CardShowSaleLine
from ..money import dollars, split_even, split_proportional
from .cards import cost_per_card_cents
from .low_value_cards import Pool
from .sales import take_tax_out

# A card worth up to the first amount counts as the second. Above the last one it counts as its own price.
PRICE_RANGES = ((500, 300), (1500, 1000), (5000, 3000))

# In cents, for a seller who may not see costs: a card that nobody gave a price, and one from the low-value pile.
UNKNOWN_WORTH = 1000
LOW_VALUE_WORTH = 100


@dataclass(frozen=True)
class Part:
    """One card, or one pile, in the sale. ``paid_cents`` is what the buyer pays for it, when the seller set it."""

    weight: int
    paid_cents: int | None = None


def card_weight(card: Card, *, by_cost: bool) -> int:
    """By its asking price, or without one what it was last seen selling for, or its cost. When the seller may not see
    costs, a card without either counts as UNKNOWN_WORTH: the split would give its cost away (#582)."""
    without = cost_per_card_cents(card) if by_cost else UNKNOWN_WORTH
    worth = card.listed_price_cents or card.seen_sold_price_cents or without
    return next((weight for highest, weight in PRICE_RANGES if worth <= highest), worth)


def pile_weight(pile: Pool, count: int, *, by_cost: bool) -> int:
    """Low-value cards count for what they cost on average, or for the same reason as LOW_VALUE_WORTH each."""
    if not by_cost:
        return LOW_VALUE_WORTH * count
    return pile.cost_cents * count // pile.cards if pile.cards else 0


def split_total(total_cents: int, parts: Sequence[Part]) -> tuple[list[int], int]:
    """Each part's price without tax, and the tax. Together they are exactly ``total_cents``."""
    price, tax = take_tax_out(total_cents)
    fixed = [part.paid_cents for part in parts if part.paid_cents is not None]
    if any(paid < 0 for paid in fixed):
        raise BookkeepingError("A price can't be negative.")
    everything_set = len(fixed) == len(parts)
    if sum(fixed) > total_cents or (everything_set and sum(fixed) != total_cents):
        raise BookkeepingError(
            f"The cards add up to {dollars(sum(fixed))}, but the buyer pays {dollars(total_cents)}.", Figures.TYPED
        )
    if everything_set:
        return split_proportional(price, fixed), tax
    left = price - sum(take_tax_out(paid)[0] for paid in fixed)
    if sum(fixed) == total_cents or left <= 0:
        raise BookkeepingError("Nothing is left for the other cards. Lower a price, or raise the total.")
    shares = iter(split_proportional(left, [part.weight for part in parts if part.paid_cents is None]))
    return [next(shares) if part.paid_cents is None else take_tax_out(part.paid_cents)[0] for part in parts], tax


def cards_that_share_a_price(session: Session, card_ids: Sequence[int]) -> set[int]:
    """The cards sold at a show together with others for one price, which may have been split by what they cost."""
    sharing = (
        select(CardShowSaleLine.sale_id)
        .where(CardShowSaleLine.paid_cents.is_(None))
        .group_by(CardShowSaleLine.sale_id)
        .having(func.count() > 1)
    )
    lines = select(CardShowSaleLine.card_id).where(
        CardShowSaleLine.card_id.in_(card_ids),
        CardShowSaleLine.paid_cents.is_(None),
        CardShowSaleLine.sale_id.in_(sharing),
    )
    return set(session.scalars(lines))


def split_buy(total_cents: int, prices: Sequence[int | None]) -> list[int]:
    """What each card bought for one price cost. The cards without a price of their own share the rest evenly: they are
    new, so CARDLOT doesn't know what they are worth."""
    fixed = [price for price in prices if price is not None]
    if any(price < 0 for price in fixed):
        raise BookkeepingError("A price can't be negative.")
    if sum(fixed) > total_cents or (len(fixed) == len(prices) and sum(fixed) != total_cents):
        raise BookkeepingError(
            f"The cards add up to {dollars(sum(fixed))}, but we pay {dollars(total_cents)}.", Figures.TYPED
        )
    shares = iter(split_even(total_cents - sum(fixed), len(prices) - len(fixed)))
    return [next(shares) if price is None else price for price in prices]
