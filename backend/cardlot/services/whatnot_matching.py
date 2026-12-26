"""Which card a Whatnot order sold (issue #139). The results of the show marked it sold already
(services/whatnot.py), so the cards that still wait for their money are the ones to choose from. When nothing is
certain, a person picks."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    Card,
    CardStatus,
    Channel,
    PayoutLine,
    SaleItem,
    SaleItemOutcome,
    ShowResult,
    ShowStatus,
    WhatnotShow,
    WhatnotShowCard,
)

# The report's times are in UTC, and an evening show can go on after midnight.
SHOW_DAYS = timedelta(days=1)

PICK_ONE = "No card of a Whatnot show fits this order for certain. Pick the card."
PICK_SEVERAL = "This order sold {count} at once. Pick every card that was sold."


@dataclass(frozen=True)
class Order:
    """What a line of the weekly report says about a sale. ``prices`` are before and after the coupon."""

    label: str
    title: str
    prices: tuple[int, ...]
    placed_on: date | None
    quantity: int = 1


def waiting_cards(session: Session) -> dict[int, WhatnotShowCard]:
    """The cards sold in a finished show whose payout isn't booked yet, by card id."""
    has_sale = select(SaleItem.id).where(SaleItem.card_id == Card.id, SaleItem.outcome == SaleItemOutcome.SOLD).exists()
    rows = session.scalars(
        select(WhatnotShowCard)
        .join(WhatnotShow)
        .join(Card, Card.id == WhatnotShowCard.card_id)
        .where(
            WhatnotShow.status != ShowStatus.OPEN,
            WhatnotShowCard.result == ShowResult.SOLD,
            Card.status == CardStatus.SOLD,
            Card.sold_channel == Channel.WHATNOT,
            ~has_sale,
        )
        .order_by(WhatnotShow.show_date, WhatnotShowCard.id)
    )
    return {row.card_id: row for row in rows}


def is_in_open_show(session: Session, card: Card) -> bool:
    query = select(WhatnotShowCard.id).join(WhatnotShow)
    query = query.where(WhatnotShowCard.card_id == card.id, WhatnotShow.status == ShowStatus.OPEN)
    return session.scalars(query).first() is not None


def find(session: Session, orders: list[Order]) -> list[list[Card]]:
    """The cards of each order, or none where it isn't certain. All orders are looked at together: two orders of $20
    and one $20 card is as unclear as the other way round. Orders that name their card go first."""
    found = [_by_label(session, order.label) for order in orders]
    listings = _listings(session)
    for by_name in (True, False):
        taken = {card.id for cards in found for card in cards}
        listings = [rows for rows in listings if rows[0].card_id not in taken]
        open_orders = [index for index, order in enumerate(orders) if not found[index] and order.quantity == 1]
        fits = {index: [rows for rows in listings if _fits(orders[index], rows, by_name)] for index in open_orders}
        for index in open_orders:
            if len(fits[index]) != 1 or sum(fits[index][0] in others for others in fits.values()) != 1:
                continue
            found[index] = [row.card for row in fits[index][0]]
    return found


def _by_label(session: Session, label: str) -> list[Card]:
    return list(session.scalars(select(Card).where(Card.serial == label))) if label else []


def suggestions(session: Session, line: PayoutLine, limit: int) -> list[Card]:
    """For a person to pick from: the waiting cards, first those with the same price, then by their name."""
    words = _words(line.title)
    rows = sorted(
        waiting_cards(session).values(),
        key=lambda row: (row.sold_cents != line.item_cents, -len(words & _words(row.card.description)), row.id),
    )
    return [row.card for row in rows[:limit]]


def _listings(session: Session) -> list[list[WhatnotShowCard]]:
    """What was sold as one: a card, or the cards of a 2-for-1."""
    together: dict[tuple[int, str, int], list[WhatnotShowCard]] = defaultdict(list)
    for row in waiting_cards(session).values():
        key = ("card", row.id) if row.bundle is None else ("bundle", row.bundle)
        together[(row.show_id, *key)].append(row)
    return list(together.values())


def _fits(order: Order, rows: list[WhatnotShowCard], by_name: bool) -> bool:
    """This was sold for that price, in a show of that day, and with ``by_name`` under the same words."""
    if order.placed_on is None or abs(rows[0].show.show_date - order.placed_on) > SHOW_DAYS:
        return False
    if sum(row.sold_cents or 0 for row in rows) not in order.prices:
        return False
    return not by_name or _words(" ".join(row.card.description for row in rows)) == _words(order.title)


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))
