"""One price for several cards at a show, split over them (#233).

The buyer hands over one amount with the sales tax in it. The tax comes out first; the rest is split by what each card
is roughly worth. Cards in the same price range count the same, so they split evenly. The seller can set what the buyer
pays for some of the cards; the others share what is left.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from ..errors import BookkeepingError
from ..models import Card
from ..money import dollars, split_proportional
from .cards import cost_per_card_cents
from .low_value_cards import Pool
from .sales import take_tax_out

# A card worth up to the first amount counts as the second. Above the last one it counts as its own price.
PRICE_RANGES = ((500, 300), (1500, 1000), (5000, 3000))


@dataclass(frozen=True)
class Part:
    """One card, or one pile, in the sale. ``paid_cents`` is what the buyer pays for it, when the seller set it."""

    weight: int
    paid_cents: int | None = None


def card_weight(card: Card) -> int:
    """By its asking price, or without one what it was last seen selling for, or its cost."""
    worth = card.listed_price_cents or card.seen_sold_price_cents or cost_per_card_cents(card)
    return next((weight for highest, weight in PRICE_RANGES if worth <= highest), worth)


def pile_weight(pile: Pool, count: int) -> int:
    """Low-value cards count for what they cost on average."""
    return pile.cost_cents * count // pile.cards if pile.cards else 0


def split_total(total_cents: int, parts: Sequence[Part]) -> tuple[list[int], int]:
    """Each part's price without tax, and the tax. Together they are exactly ``total_cents``."""
    price, tax = take_tax_out(total_cents)
    fixed = [part.paid_cents for part in parts if part.paid_cents is not None]
    if any(paid < 0 for paid in fixed):
        raise BookkeepingError("A price can't be negative.")
    everything_set = len(fixed) == len(parts)
    if sum(fixed) > total_cents or (everything_set and sum(fixed) != total_cents):
        raise BookkeepingError(f"The cards add up to {dollars(sum(fixed))}, but the buyer pays {dollars(total_cents)}.")
    if everything_set:
        return split_proportional(price, fixed), tax
    left = price - sum(take_tax_out(paid)[0] for paid in fixed)
    shares = iter(split_proportional(left, [part.weight for part in parts if part.paid_cents is None]))
    return [next(shares) if part.paid_cents is None else take_tax_out(part.paid_cents)[0] for part in parts], tax
