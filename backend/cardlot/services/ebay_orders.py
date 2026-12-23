"""Hearing about eBay sales before the payout (#231, step 3).

Every few minutes CARDLOT asks eBay for new and changed orders, which only reads. A card eBay sold is locked: it
can't be sold, traded or put in a show until the payout books it. Nothing is posted here; cost and inventory move with
the payout. A cancelled order frees the card again. Only the order number is kept, never anything about the buyer.
"""

from __future__ import annotations

import logging
import threading
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..db import session_scope
from ..ebay import SCOPE_ORDERS, EbayClient
from ..models import AuditLog, Card, CardStatus, Channel, Sale, SaleItem, WhatnotShowPlan
from . import ebay_account, notifications
from .cards import SELLABLE_STATUSES

CHECK_EVERY_SECONDS = 5 * 60
DAYS_BACK = 7  # far enough to catch what sold while CARDLOT was closed
TWICE = "card.sold_twice"

logger = logging.getLogger(__name__)


def check_orders(session: Session, ebay: EbayClient | None) -> None:
    if ebay is None or ebay_account.connection(session, ebay) is None:
        return
    token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_ORDERS,))
    orders = ebay.changed_orders(token, datetime.now(UTC) - timedelta(days=DAYS_BACK))
    sold: list[str] = []
    twice: list[str] = []
    for order in orders:
        _take(session, order, sold, twice)
    notifications.sold_on_ebay(session, sold, twice)
    session.flush()


def _take(session: Session, order: dict[str, Any], sold: list[str], twice: list[str]) -> None:
    order_id = order.get("orderId", "")
    if not order_id:
        return
    if (order.get("cancelStatus") or {}).get("cancelState") == "CANCELED":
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
        if card.status in SELLABLE_STATUSES and not card.ebay_order_id:
            card.ebay_order_id = order_id
            sold.append(card.serial)
            _off_the_planned_show(session, card.id)
            audit.log(session, None, "card.sold_on_ebay", "card", card.id, f"{card.serial}, order {order_id}")
        elif card.ebay_order_id or (card.status == CardStatus.SOLD and card.sold_channel != Channel.EBAY):
            # Written down, so the same order isn't reported at every check.
            detail = f"{card.serial}, order {order_id}"
            if not session.scalars(select(AuditLog).where(AuditLog.action == TWICE, AuditLog.detail == detail)).first():
                audit.log(session, None, TWICE, "card", card.id, detail)
                session.flush()
                twice.append(card.serial)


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


def keep_checking(factory: sessionmaker[Session], ebay: EbayClient | None, stop: threading.Event) -> None:
    """Runs in its own thread until ``stop`` is set. One failed round must not end it, so it is logged."""
    while not stop.is_set():
        try:
            with session_scope(factory) as session:
                check_orders(session, ebay)
        except Exception:
            logger.exception("The eBay order check failed; trying again in %s seconds.", CHECK_EVERY_SECONDS)
        stop.wait(CHECK_EVERY_SECONDS)
