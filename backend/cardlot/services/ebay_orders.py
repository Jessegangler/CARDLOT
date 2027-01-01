"""Hearing about eBay sales before the payout (#231, step 3).

Every few minutes CARDLOT asks eBay for new and changed orders, which only reads. A card eBay sold is locked: it
can't be sold, traded or put in a show until the payout books it. Nothing is posted here; cost and inventory move with
the payout. A cancelled order frees the card again. Of a group, only as many cards wait as eBay sold (#476). Only the
order number is kept, never anything about the buyer.

An order for a card that already left another way is a double sale (step 4, services/double_sales.py). To hear about one
fast, eBay is asked every minute for WATCH_MINUTES after a listed card is sold elsewhere.
"""

from __future__ import annotations

import logging
import re
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..db import session_scope
from ..ebay import SCOPE_ORDERS, EbayClient, EbayError
from ..errors import BookkeepingError
from ..models import (
    OWN_PLACE,
    Card,
    CardStatus,
    Channel,
    PayoutLine,
    Sale,
    SaleItem,
    StillLiveOnEbay,
    User,
    WhatnotShowPlan,
    utcnow,
)
from ..permissions import Permission, require
from . import (
    double_sales,
    ebay_account,
    ebay_auctions,
    ebay_ending,
    ebay_group_orders,
    ebay_health,
    ebay_matching,
    ebay_quantities,
    not_received,
    notifications,
    payout_fetch,
    sabo_watches,
)
from .cards import SELLABLE_STATUSES

CHECK_EVERY_SECONDS = 5 * 60
DAYS_BACK = 7  # far enough to catch what sold while CARDLOT was closed
MOST_DAYS_BACK = 90
WATCH_EVERY_SECONDS = 60
PAYOUTS_EVERY_SECONDS = 60 * 60
NOT_RECEIVED_EVERY_SECONDS = 6 * 60 * 60
WATCH_MINUTES = 30
# A little further back than the watch itself, so an order from right before the sale is in it too.
WATCH_BACK = timedelta(minutes=WATCH_MINUTES + 10)
SOLD_ELSEWHERE = (Channel.IN_PERSON, Channel.WHATNOT, Channel.DIRECT, Channel.TRADE)

logger = logging.getLogger(__name__)


def check_orders(session: Session, ebay: EbayClient, *, watching: bool = False) -> None:
    """``watching``: the quick look every minute, only at the newest orders. The full one looks at refunds too."""
    if ebay_account.connection(session, ebay) is None:
        return
    token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_ORDERS,))
    orders = ebay.changed_orders(token, datetime.now(UTC) - (WATCH_BACK if watching else _far_enough_back(session)))
    sold: list[str] = []
    twice: list[str] = []
    for order in orders:
        _take(session, order, sold, twice)
    notifications.sold_on_ebay(session, sold, twice)
    if not watching:
        session.commit()  # nothing may hold the database while eBay is asked again
        double_sales.check_refunds(session, ebay, token)
    session.flush()


def _far_enough_back(session: Session) -> timedelta:
    """Back to the last time eBay answered, for the orders missed while it didn't."""
    last = ebay_health.last_looked(session)
    missed = datetime.now(UTC) - last + timedelta(hours=1) if last else timedelta()
    return min(max(missed, timedelta(days=DAYS_BACK)), timedelta(days=MOST_DAYS_BACK))


def _take(session: Session, order: dict[str, Any], sold: list[str], twice: list[str]) -> None:
    order_id = order.get("orderId", "")
    if not order_id:
        return
    if (order.get("cancelStatus") or {}).get("cancelState") == double_sales.CANCELED:
        double_sales.note_cancelled_on_ebay(session, order_id)
        for card in session.scalars(select(Card).where(Card.ebay_order_id == order_id)):
            card.ebay_order_id, card.ebay_order_by_hand = "", False
            audit.log(session, None, "card.ebay_order_cancelled", "card", card.id, card.serial)
        for card, count in ebay_group_orders.cancelled(session, order_id):
            ebay_quantities.order_cancelled(session, card, count)
            audit.log(session, None, "card.ebay_order_cancelled", "card", card.id, card.serial)
        return
    cards = _cards_in(session, order)
    for card, count in cards.items():
        if card.group_count > 1 or ebay_group_orders.is_known(session, card, order_id):
            _take_from_group(session, card, order_id, count, sold)
            continue
        if card.ebay_order_id and (card.ebay_order_id == order_id or card.ebay_order_by_hand):
            # Known already. A number a person typed gives way to eBay's own: it may have had a typo.
            card.ebay_order_id, card.ebay_order_by_hand = order_id, False
            continue
        # A payout already booked this card for this order. If it has come back since, the old order mustn't lock it.
        if _booked(session, card, order_id):
            continue
        left = double_sales.left_another_way(session, card)
        known = double_sales.known(session, card, order_id)
        if known is not None:
            if known.by_hand:
                double_sales.confirm_typed(session, card, order)
            # The other sale was undone, so the card is here for eBay's buyer after all.
            if left is None and known.settled_at is None and known.cancelled_at is None:
                double_sales.keep_for_order(session, None, known)
        elif left is not None:
            if not double_sales.already_booked(session, order_id) and not double_sales.confirm_typed(
                session, card, order
            ):
                row = double_sales.found(session, card, order, left)
                row.other_cards = max(row.other_cards, len(cards) - 1)  # eBay counts a lot as one
                twice.append(card.serial)
        elif card.status in SELLABLE_STATUSES:
            _lock(session, card, order_id)
            sold.append(card.serial)
            audit.log(session, None, "card.sold_on_ebay", "card", card.id, f"{card.serial}, order {order_id}")


def _cards_in(session: Session, order: dict[str, Any]) -> dict[Card, int]:
    """The cards CARDLOT knows in this order, and how many of each. One card can be on several lines. A listing that
    several cards share is asked about once."""
    counts: dict[Card, int] = {}
    for line in order.get("lineItems", []):
        match = _match(session, line)
        for card in match.cards:
            counts[card] = counts.get(card, 0) + line.get("quantity", 1)
        if match.maybe and not _in_a_payout(session, order["orderId"]):
            notifications.sold_on_ebay_which(session, order["orderId"], [card.serial for card in match.maybe])
    return counts


def _in_a_payout(session: Session, order_id: str) -> bool:
    """Its payout came in already, and asks for any card it couldn't place."""
    return session.scalars(select(PayoutLine.id).where(PayoutLine.order_number == order_id)).first() is not None


def _take_from_group(session: Session, card: Card, order_id: str, count: int, sold: list[str]) -> None:
    """Once per order, and not when its payout came in first: that asks about any card it couldn't place."""
    if card.status not in SELLABLE_STATUSES or ebay_group_orders.is_known(session, card, order_id):
        return
    if double_sales.already_booked(session, order_id):
        return
    missing = ebay_group_orders.keep(session, card, order_id, count)
    ebay_quantities.sold(session, card, count)
    if missing:
        notifications.sold_on_ebay_too_many(session, card.serial, count, missing)
    else:
        sold.append(card.serial if count == 1 else f"{count} x {card.serial}")
    audit.log(session, None, "card.sold_on_ebay", "card", card.id, f"{count} x {card.serial}, order {order_id}")


def _booked(session: Session, card: Card, order_id: str) -> bool:
    booked = select(SaleItem.id).join(Sale).where(SaleItem.card_id == card.id, Sale.order_number == order_id)
    return session.scalars(booked.where(Sale.channel == Channel.EBAY)).first() is not None


def _lock(session: Session, card: Card, order_id: str, by_hand: bool = False) -> None:
    card.ebay_order_id, card.ebay_order_by_hand = order_id, by_hand
    _off_the_planned_show(session, card.id)


def _off_the_planned_show(session: Session, card_id: int) -> None:
    for plan in session.scalars(select(WhatnotShowPlan)):
        kept = [picked for picked in plan.cards if picked.get("card_id") != card_id]
        if len(kept) != len(plan.cards):
            plan.cards, plan.version = kept, plan.version + 1


def _match(session: Session, line: dict[str, Any]) -> ebay_matching.Match:
    return ebay_matching.find(session, line.get("sku") or "", line.get("legacyItemId") or "")


# Without eBay connected, or for whoever sees eBay's email first (#231, step 5)

ORDER_NUMBER = re.compile(r"\d{2}-\d{5}-\d{5}")


def sold_by_hand(session: Session, ebay: EbayClient | None, user: User, card: Card, typed: str) -> None:
    """A person saw that eBay sold this card: it is locked as if CARDLOT had heard it. If it already left another way,
    everyone gets the "Sold twice" alert."""
    require(user, "say that eBay sold a card", Permission.SELL)
    order_id = typed.strip()
    if ORDER_NUMBER.fullmatch(order_id) is None:
        raise BookkeepingError("Type the order number from eBay's email, such as 12-34567-89012.")
    if card.group_count > 1:
        raise BookkeepingError(
            f"{card.serial} is a group of {card.group_count}. The payout takes out what eBay sold: nothing to do here."
        )
    if card.ebay_order_id and card.status != CardStatus.SOLD:
        raise BookkeepingError(f"{card.serial} already waits for the payout of eBay order {card.ebay_order_id}.")
    if double_sales.already_booked(session, order_id):
        raise BookkeepingError(f"A payout already booked eBay order {order_id}.")
    if double_sales.known(session, card, order_id):
        raise BookkeepingError(f"CARDLOT already knows about eBay order {order_id} for {card.serial}.")
    left = double_sales.left_another_way(session, card)
    if left is None and card.status not in SELLABLE_STATUSES:
        raise BookkeepingError(f"{card.serial} is already marked Sold.")
    order = double_sales.ask_ebay(session, ebay, order_id)
    matches = [_match(session, line) for line in order.get("lineItems", [])] if order is not None else []
    if order is not None and not any(card in (*match.cards, *match.maybe) for match in matches):
        raise BookkeepingError(f"eBay order {order_id} is for another card. Check the number.")
    if left is not None:
        double_sales.found(session, card, order or {"orderId": order_id}, left, user, by_hand=order is None)
        notifications.sold_on_ebay(session, [], [card.serial])
    else:
        _lock(session, card, order_id, by_hand=order is None)
        notifications.sold_on_ebay(session, [card.serial], [])
        detail = f"{card.serial}, order {order_id}"
        audit.log(session, user, "card.sold_on_ebay_by_hand", "card", card.id, detail)
    session.flush()


def free_by_hand(session: Session, user: User, card: Card) -> None:
    """The eBay order was cancelled, or its number was wrong: the card can be sold again. If eBay still has the order,
    the next check locks the card again."""
    require(user, "free a card eBay sold", Permission.REFUND)
    if not card.ebay_order_id or card.status == CardStatus.SOLD:
        raise BookkeepingError(f"{card.serial} isn't waiting for an eBay payout.")
    detail = f"{card.serial}, order {card.ebay_order_id}"
    card.ebay_order_id, card.ebay_order_by_hand = "", False
    audit.log(session, user, "card.ebay_order_cancelled", "card", card.id, detail)
    session.flush()


# The regular check


def sold_elsewhere_lately(session: Session) -> bool:
    """A listed card was sold another way in the last WATCH_MINUTES: eBay may have sold it too."""
    lately = select(StillLiveOnEbay.id).where(
        or_(
            StillLiveOnEbay.how.in_([channel.value for channel in SOLD_ELSEWHERE]),
            StillLiveOnEbay.how.startswith(OWN_PLACE),
        ),
        StillLiveOnEbay.left_at >= utcnow() - timedelta(minutes=WATCH_MINUTES),
    )
    return session.scalars(lately).first() is not None


def look_at_ebay(factory: sessionmaker[Session], ebay: EbayClient) -> None:
    """The whole check: does the sign-in still work, end what should have ended, then the orders. What eBay answered is
    saved, and if something is wrong Sabo says so at once. Each step is saved by itself, so one that fails doesn't take
    back what eBay already did."""
    problem: EbayError | None = None
    try:
        with session_scope(factory) as session:
            if ebay_account.connection(session, ebay) is None:
                return
            ebay_account.seller_token(session, ebay)  # the permission for listings; the orders ask for their own
        with session_scope(factory) as session:
            ebay_ending.retry_endings(session, ebay)
        with session_scope(factory) as session:
            check_orders(session, ebay)
        with session_scope(factory) as session:
            ebay_auctions.look_at_ended(session, ebay)  # after the orders: a sold card is locked by then
    except EbayError as refused:
        problem = refused
    with session_scope(factory) as session:
        if problem is None:
            ebay_health.worked(session)
        else:
            ebay_health.failed(session, problem)
        sabo_watches.look_at_ebay_watch(session)


def _watch_orders(factory: sessionmaker[Session], ebay: EbayClient) -> None:
    """The quick look every minute after a listed card is sold elsewhere."""
    try:
        with session_scope(factory) as session:
            if not sold_elsewhere_lately(session) or ebay_account.connection(session, ebay) is None:
                return
            check_orders(session, ebay, watching=True)
            ebay_health.looked(session)
    except EbayError as refused:
        with session_scope(factory) as session:
            ebay_health.failed(session, refused)
            sabo_watches.look_at_ebay_watch(session)


def look_for_payouts(factory: sessionmaker[Session], ebay: EbayClient, files_dir: Path | None) -> None:
    """Once an hour (#229). It has a permission of its own, so its failure says nothing about listings and orders."""
    try:
        with session_scope(factory) as session:
            if ebay_account.connection(session, ebay) is None:
                return
            payout_fetch.bring_in_new(session, ebay, files_dir)
    except BookkeepingError as problem:  # an EbayError too
        with session_scope(factory) as session:
            ebay_health.payouts_failed(session, problem)
    with session_scope(factory) as session:
        sabo_watches.look_at_ebay_watch(session)


def look_for_not_received(factory: sessionmaker[Session], ebay: EbayClient) -> None:
    """Every few hours (#318). It has a permission of its own, so its failure says nothing about listings and orders."""
    problem: BookkeepingError | None = None
    try:
        with session_scope(factory) as session:
            if ebay_account.connection(session, ebay) is None:
                return
            not_received.check(session, ebay)
    except BookkeepingError as refused:  # an EbayError too
        problem = refused
    with session_scope(factory) as session:
        ebay_health.not_received_read(session, problem)


def keep_checking(
    factory: sessionmaker[Session], ebay: EbayClient, stop: threading.Event, files_dir: Path | None = None
) -> None:
    """Runs in its own thread until ``stop`` is set, and looks at eBay before anything else. One failed round must not
    end it, so it is logged. A round is a few questions to eBay however many cards are watched, and ebay_limits.py stops
    it when eBay says to slow down. ``ebay_health.look_now`` makes it look at once."""
    next_full = next_payouts = next_not_received = 0.0
    while not stop.is_set():
        try:
            if ebay_health.look_now.is_set() or time.monotonic() >= next_full:
                ebay_health.look_now.clear()
                next_full = time.monotonic() + CHECK_EVERY_SECONDS
                look_at_ebay(factory, ebay)
                if time.monotonic() >= next_payouts:
                    next_payouts = time.monotonic() + PAYOUTS_EVERY_SECONDS
                    look_for_payouts(factory, ebay, files_dir)
                if time.monotonic() >= next_not_received:
                    next_not_received = time.monotonic() + NOT_RECEIVED_EVERY_SECONDS
                    look_for_not_received(factory, ebay)
            else:
                _watch_orders(factory, ebay)
        except Exception:
            logger.exception("The eBay check failed; trying again in a few minutes.")
        ebay_health.look_now.wait(WATCH_EVERY_SECONDS)
