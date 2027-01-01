"""What eBay and Whatnot gave back on an order, put on the cards of its sale (#720).

A refund line of a payout names the order, never the card. The books take the money off when the payout is posted; here
the sale hears about it too, so that the profit per card and the lots agree with the books. Returns says what became of
a card, and that card's refund is then its whole price. What is left of the order's refunds is shared by the other
cards, by price. It is worked out again from the posted lines each time, so the order in which a refund, its sale and a
return come in makes no difference, and nothing counts twice.
"""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    Channel,
    JournalEntry,
    Payout,
    PayoutLine,
    PayoutStatus,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
)
from . import consigned_sales

REFUND = "refund"  # PayoutLine.kind
PLATFORMS = (Channel.EBAY, Channel.WHATNOT)


@dataclass(frozen=True)
class OrderRefund:
    """The refund lines of one posted payout on one order."""

    day: date
    reference: str
    price_cents: int
    others_cents: int  # shipping given back is below zero, fees that came back are above


def pile_price(item: SalePileItem, first: int, last: int) -> int:
    """What the cards after ``first`` up to ``last`` were sold for. The difference of two running totals, so that all of
    them together are exactly the price."""
    return item.price_cents * last // item.count - item.price_cents * first // item.count


def split_up_to(total: int, rooms: Sequence[int]) -> list[int]:
    """Share ``total`` in proportion to ``rooms``, and never more than its room to any."""
    in_all = sum(rooms)
    total = max(0, min(total, in_all))
    shares, room_before, shared = [], 0, 0
    for room in rooms:
        room_before += room
        until_here = total * room_before // in_all if in_all else 0
        shares.append(until_here - shared)
        shared = until_here
    return shares


def posted_refunds(
    session: Session, orders: Iterable[str] | None = None
) -> dict[tuple[Channel, str], list[OrderRefund]]:
    """By platform and order number, oldest first. Without ``orders``: of every order."""
    lines = (
        select(Payout.channel, PayoutLine, JournalEntry.id, JournalEntry.entry_date, JournalEntry.reference)
        .join(Payout, Payout.id == PayoutLine.payout_id)
        .join(JournalEntry, JournalEntry.id == Payout.entry_id)
        .where(
            Payout.channel.in_(PLATFORMS),
            Payout.status != PayoutStatus.DRAFT,
            PayoutLine.kind == REFUND,
            PayoutLine.order_number != "",
        )
        .order_by(JournalEntry.entry_date, JournalEntry.id)
    )
    if orders is not None:
        lines = lines.where(PayoutLine.order_number.in_(set(orders)))
    found: dict[tuple[Channel, str], dict[int, OrderRefund]] = defaultdict(dict)
    for channel, line, entry_id, day, reference in session.execute(lines):
        of_order = found[channel, line.order_number]
        before = of_order.get(entry_id)
        others = line.shipping_cents + line.charity_cents + sum(json.loads(line.fees_json).values())
        of_order[entry_id] = OrderRefund(
            day,
            reference,
            (before.price_cents if before else 0) - line.item_cents,
            (before.others_cents if before else 0) + others,
        )
    return {order: list(refunds.values()) for order, refunds in found.items()}


def put_on_sale(session: Session, sale: Sale) -> None:
    """Share what the platform gave back on this sale's order. An order with a card of someone else is left alone: its
    refund waits in 9000 until Returns says which card it was about (#294)."""
    if sale.channel not in PLATFORMS or not sale.order_number:
        return
    refunds = posted_refunds(session, [sale.order_number]).get((sale.channel, sale.order_number))
    if not refunds or consigned_sales.is_in_order(session, sale.order_number):
        return
    items: list[SaleItem | SalePileItem] = [*sale.items, *sale.pile_items]
    settled = [_settled_cents(item) for item in items]
    rooms = [item.price_cents - cents for item, cents in zip(items, settled, strict=True)]
    left = sum(refund.price_cents for refund in refunds) - sum(settled)
    for item, cents, share in zip(items, settled, split_up_to(left, rooms), strict=True):
        item.refunded_cents = cents + share
    others = sum(refund.others_cents for refund in refunds)
    weights = [item.refunded_cents for item in items] if any(item.refunded_cents for item in items) else rooms
    shares = split_up_to(abs(others), [weight * abs(others) for weight in weights])
    for item, share in zip(items, shares, strict=True):
        if isinstance(item, SaleItem):
            item.refund_fees_cents = share if others > 0 else -share


def put_on_sales(session: Session, orders: Iterable[tuple[Channel, str]]) -> None:
    """The same for the sales of several orders."""
    for channel, order_number in dict.fromkeys(orders):
        if order_number:
            sales = select(Sale).where(Sale.channel == channel, Sale.order_number == order_number)
            for sale in session.scalars(sales).all():
                put_on_sale(session, sale)


def _settled_cents(item: SaleItem | SalePileItem) -> int:
    """What Returns already counts as given back: all of a card's price, or the part of the pile cards that are back."""
    if isinstance(item, SalePileItem):
        return pile_price(item, 0, item.returned)
    return 0 if item.outcome == SaleItemOutcome.SOLD else item.refunded_cents
