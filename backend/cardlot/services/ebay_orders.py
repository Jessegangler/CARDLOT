"""Hearing about eBay sales before the payout (#231, step 3).

Every few minutes CARDLOT asks eBay for new and changed orders, which only reads. A card eBay sold is locked: it
can't be sold, traded or put in a show until the payout books it. Nothing is posted here; cost and inventory move with
the payout. A cancelled order frees the card again. Only the order number is kept, never anything about the buyer.

An order for a card that already left another way is a double sale (step 4, services/double_sales.py). To hear about one
fast, eBay is asked every minute for WATCH_MINUTES after a listed card is sold elsewhere.
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..db import session_scope
from ..ebay import SCOPE_ORDERS, EbayClient
from ..models import Card, Channel, Sale, SaleItem, StillLiveOnEbay, WhatnotShowPlan, utcnow
from . import double_sales, ebay_account, notifications
from .cards import SELLABLE_STATUSES

CHECK_EVERY_SECONDS = 5 * 60
DAYS_BACK = 7  # far enough to catch what sold while CARDLOT was closed
WATCH_EVERY_SECONDS = 60
WATCH_MINUTES = 30
# A little further back than the watch itself, so an order from right before the sale is in it too.
WATCH_BACK = timedelta(minutes=WATCH_MINUTES + 10)
SOLD_ELSEWHERE = (Channel.IN_PERSON, Channel.WHATNOT, Channel.DIRECT, Channel.TRADE)

logger = logging.getLogger(__name__)


def check_orders(session: Session, ebay: EbayClient | None, *, watching: bool = False) -> None:
    """``watching``: the quick look every minute, only at the newest orders. The full one looks at refunds too."""
    if ebay is None or ebay_account.connection(session, ebay) is None:
        return
    token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_ORDERS,))
    orders = ebay.changed_orders(token, datetime.now(UTC) - (WATCH_BACK if watching else timedelta(days=DAYS_BACK)))
    sold: list[str] = []
    twice: list[str] = []
    for order in orders:
        _take(session, order, sold, twice)
    notifications.sold_on_ebay(session, sold, twice)
    if not watching:
        double_sales.check_refunds(session, ebay, token)
    session.flush()


def _take(session: Session, order: dict[str, Any], sold: list[str], twice: list[str]) -> None:
    order_id = order.get("orderId", "")
    if not order_id:
        return
    if (order.get("cancelStatus") or {}).get("cancelState") == double_sales.CANCELED:
        double_sales.note_cancelled_on_ebay(session, order_id)
        for card in session.scalars(select(Card).where(Card.ebay_order_id == order_id)):
            card.ebay_order_id = ""
            audit.log(session, None, "card.ebay_order_cancelled", "card", card.id, card.serial)
        return
    for line in order.get("lineItems", []):
        card = _card_of(session, line)
        # A group sells one card at a time and can't be locked as a whole: the payout takes its one card.
        if card is None or card.ebay_order_id == order_id or card.group_count > 1:
            continue
        # A payout already booked this card for this order. If it has come back since, the old order mustn't lock it.
        if _booked(session, card, order_id):
            continue
        left = double_sales.left_another_way(session, card)
        known = double_sales.known(session, card, order_id)
        if known is not None:
            # The other sale was undone, so the card is here for eBay's buyer after all.
            if left is None and known.settled_at is None and known.cancelled_at is None:
                double_sales.keep_for_order(session, None, known)
        elif left is not None:
            if not double_sales.already_booked(session, order_id):
                double_sales.found(session, card, order, left)
                twice.append(card.serial)
        elif card.status in SELLABLE_STATUSES:
            card.ebay_order_id = order_id
            sold.append(card.serial)
            _off_the_planned_show(session, card.id)
            audit.log(session, None, "card.sold_on_ebay", "card", card.id, f"{card.serial}, order {order_id}")


def _booked(session: Session, card: Card, order_id: str) -> bool:
    booked = select(SaleItem.id).join(Sale).where(SaleItem.card_id == card.id, Sale.order_number == order_id)
    return session.scalars(booked.where(Sale.channel == Channel.EBAY)).first() is not None


def _off_the_planned_show(session: Session, card_id: int) -> None:
    for plan in session.scalars(select(WhatnotShowPlan)):
        kept = [picked for picked in plan.cards if picked.get("card_id") != card_id]
        if len(kept) != len(plan.cards):
            plan.cards, plan.version = kept, plan.version + 1


def _card_of(session: Session, line: dict[str, Any]) -> Card | None:
    """By Custom Label (the serial), then eBay's item number, as the payout import does."""
    if line.get("sku"):
        card = session.scalars(select(Card).where(Card.serial == line["sku"])).first()
        if card is not None:
            return card
    if line.get("legacyItemId"):
        return session.scalars(select(Card).where(Card.ebay_item_id == line["legacyItemId"])).first()
    return None


def sold_elsewhere_lately(session: Session) -> bool:
    """A listed card was sold another way in the last WATCH_MINUTES: eBay may have sold it too."""
    lately = select(StillLiveOnEbay.id).where(
        StillLiveOnEbay.how.in_([channel.value for channel in SOLD_ELSEWHERE]),
        StillLiveOnEbay.left_at >= utcnow() - timedelta(minutes=WATCH_MINUTES),
    )
    return session.scalars(lately).first() is not None


def keep_checking(factory: sessionmaker[Session], ebay: EbayClient | None, stop: threading.Event) -> None:
    """Runs in its own thread until ``stop`` is set. One failed round must not end it, so it is logged. A round is one
    question to eBay however many cards are watched, and ebay_limits.py stops it when eBay says to slow down."""
    next_full = 0.0
    while not stop.is_set():
        is_full = time.monotonic() >= next_full
        if is_full:
            next_full = time.monotonic() + CHECK_EVERY_SECONDS
        try:
            with session_scope(factory) as session:
                if is_full:
                    check_orders(session, ebay)
                elif sold_elsewhere_lately(session):
                    check_orders(session, ebay, watching=True)
        except Exception:
            logger.exception("The eBay order check failed; trying again in a few minutes.")
        stop.wait(WATCH_EVERY_SECONDS)
