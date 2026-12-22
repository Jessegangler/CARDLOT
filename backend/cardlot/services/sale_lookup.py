"""Finding a sale when something goes wrong with it, and the sold cards that still wait for an answer (flowchart B5)."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, selectinload

from ..models import Card, Channel, Contact, JournalEntry, Payout, PayoutLine, Sale, SaleItem, SaleItemOutcome
from .ebay_payouts import REFUND
from .problems import OWN_SALE_CHANNELS
from .text_search import contains_text


def find_sales(session: Session, search: str, limit: int) -> list[Sale]:
    """Sales in the app, newest first. Each word of ``search`` must be in a card's serial or title, the order number,
    the buyer's name or the entry's reference ("Direct sale to ...")."""
    matching = (
        select(Sale.id)
        .join(SaleItem)
        .join(Card, Card.id == SaleItem.card_id)
        .outerjoin(JournalEntry, JournalEntry.id == Sale.entry_id)
        .outerjoin(Contact, Contact.id == Sale.buyer_contact_id)
    )
    for word in search.split():
        matching = matching.where(
            contains_text(word, Card.serial, Card.description, Sale.order_number, JournalEntry.reference, Contact.name)
        )
    return _load(session, matching, limit)


def sales_waiting_for_card(session: Session) -> list[Sale]:
    """Sales with a card in ``waiting_item_ids``, newest first."""
    waiting = waiting_item_ids(session)
    return _load(session, select(SaleItem.sale_id).where(SaleItem.id.in_(waiting)), None) if waiting else []


def waiting_item_ids(session: Session) -> set[int]:
    """Sold cards whose whole price went back to the buyer, while nobody has said yet whether the card came back.

    Until someone does, the card counts as sold and its cost stays in 5000."""
    open_items = select(SaleItem.id).join(Sale).where(SaleItem.outcome == SaleItemOutcome.SOLD)
    own = open_items.where(
        Sale.channel.in_(OWN_SALE_CHANNELS),
        SaleItem.refunded_cents > 0,
        SaleItem.refunded_cents == SaleItem.price_cents,
    )
    on_ebay = open_items.where(
        Sale.channel == Channel.EBAY, Sale.order_number.in_(_orders_ebay_refunded_in_full(session))
    )
    return set(session.scalars(own)) | set(session.scalars(on_ebay))


def references(session: Session, sales: list[Sale]) -> dict[int, str]:
    """Each sale's entry reference, by sale id. eBay sales have none: their entry is the payout's."""
    rows = session.execute(
        select(Sale.id, JournalEntry.reference)
        .join(JournalEntry, JournalEntry.id == Sale.entry_id)
        .where(Sale.id.in_([sale.id for sale in sales]))
    )
    return {sale_id: reference for sale_id, reference in rows}


def _orders_ebay_refunded_in_full(session: Session) -> list[str]:
    """eBay's refund lines name the order, not the card, so only an order refunded in full says which cards: all."""
    refunded: dict[str, int] = defaultdict(int)
    lines = session.execute(
        select(PayoutLine.order_number, PayoutLine.item_cents)
        .join(Payout)
        .where(Payout.channel == Channel.EBAY, PayoutLine.kind == REFUND, PayoutLine.order_number != "")
    )
    for order_number, item_cents in lines:
        refunded[order_number] -= item_cents
    prices = session.execute(
        select(Sale.order_number, func.sum(SaleItem.price_cents))
        .join(SaleItem)
        .where(Sale.channel == Channel.EBAY, Sale.order_number.in_(refunded))
        .group_by(Sale.order_number)
    )
    return [order_number for order_number, price in prices if 0 < price <= refunded[order_number]]


def _load(session: Session, sale_ids: Select[tuple[int]], limit: int | None) -> list[Sale]:
    return list(
        session.scalars(
            select(Sale)
            .where(Sale.id.in_(sale_ids))
            .options(selectinload(Sale.items).joinedload(SaleItem.card))
            .order_by(Sale.sale_date.desc(), Sale.id.desc())
            .limit(limit)
        )
    )
