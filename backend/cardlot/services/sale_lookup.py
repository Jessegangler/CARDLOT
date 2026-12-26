"""Finding a sale when something goes wrong with it, and the sold cards that still wait for an answer (flowchart B5)."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..models import (
    Card,
    Contact,
    JournalEntry,
    JournalLine,
    Payout,
    PayoutLine,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
)
from .ebay_payouts import PLATFORMS, REFUND
from .global_search import amount_cents, day
from .problems import OWN_SALE_CHANNELS
from .text_search import contains_text


def find_sales(session: Session, search: str, limit: int) -> list[Sale]:
    """Sales in the app, newest first. Each word of ``search`` must be in a card's serial or title, the order number,
    the buyer's name or the entry's reference ("Direct sale to ..."), or be the date or an amount of the sale: what the
    buyer paid, or the price of one of its cards. An event's name and the buyer's are in the reference."""
    matching = (
        select(Sale.id)
        .outerjoin(SaleItem)
        .outerjoin(Card, Card.id == SaleItem.card_id)
        .outerjoin(SalePileItem, SalePileItem.sale_id == Sale.id)
        .outerjoin(JournalEntry, JournalEntry.id == Sale.entry_id)
        .outerjoin(Contact, Contact.id == Sale.buyer_contact_id)
    )
    for word in search.split():
        found = [
            contains_text(
                word,
                Card.serial,
                Card.description,
                SalePileItem.description,
                Sale.order_number,
                JournalEntry.reference,
                Contact.name,
            )
        ]
        if (on := day(word)) is not None:
            found.append(Sale.sale_date == on)
        if (cents := amount_cents(word)) is not None:
            paid = select(JournalLine.entry_id).where(JournalLine.debit_cents == cents)
            own = Sale.channel.in_(OWN_SALE_CHANNELS)  # a payout's entry has many sales in it
            found += [
                SaleItem.price_cents == cents,
                SalePileItem.price_cents == cents,
                own & Sale.entry_id.in_(paid),
            ]
        matching = matching.where(or_(*found))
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
    on_platform = open_items.where(Sale.channel.in_(PLATFORMS), Sale.order_number.in_(orders_refunded_in_full(session)))
    return set(session.scalars(own)) | set(session.scalars(on_platform))


def references(session: Session, sales: list[Sale]) -> dict[int, str]:
    """Each sale's entry reference, by sale id. Platform sales have none: their entry is the payout's."""
    rows = session.execute(
        select(Sale.id, JournalEntry.reference)
        .join(JournalEntry, JournalEntry.id == Sale.entry_id)
        .where(Sale.id.in_([sale.id for sale in sales]))
    )
    return {sale_id: reference for sale_id, reference in rows}


def orders_refunded_in_full(session: Session) -> list[str]:
    """The refund lines of eBay and Whatnot name the order, not the card, so only an order refunded in full says which
    cards: all."""
    refunded: dict[str, int] = defaultdict(int)
    lines = session.execute(
        select(PayoutLine.order_number, PayoutLine.item_cents)
        .join(Payout)
        .where(Payout.channel.in_(PLATFORMS), PayoutLine.kind == REFUND, PayoutLine.order_number != "")
    )
    for order_number, item_cents in lines:
        refunded[order_number] -= item_cents
    prices: dict[str, int] = defaultdict(int)
    for item in (SaleItem, SalePileItem):
        sold = (
            select(Sale.order_number, func.sum(item.price_cents))
            .join(item, item.sale_id == Sale.id)
            .where(Sale.channel.in_(PLATFORMS), Sale.order_number.in_(refunded))
            .group_by(Sale.order_number)
        )
        for order_number, cents in session.execute(sold):
            prices[order_number] += cents
    return [order_number for order_number, price in prices.items() if 0 < price <= refunded[order_number]]


def _load(session: Session, sale_ids: Select[tuple[int]], limit: int | None) -> list[Sale]:
    return list(
        session.scalars(
            select(Sale)
            .where(Sale.id.in_(sale_ids))
            .options(selectinload(Sale.items).joinedload(SaleItem.card), selectinload(Sale.pile_items))
            .order_by(Sale.sale_date.desc(), Sale.id.desc())
            .limit(limit)
        )
    )
