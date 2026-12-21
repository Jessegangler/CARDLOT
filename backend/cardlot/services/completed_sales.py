"""Every card sold and kept sold, for the dashboards and the Performance tab.

Two sources: sales recorded in the app, and sales from before the app that came in with the inventory sheet. A
cancelled, returned or fully refunded sale is left out.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from ..models import Card, CardStatus, Sale, SaleItem, SaleItemOutcome

# The sheet does not say where a card sold (blueprint: 'Imported, unknown').
UNKNOWN_CHANNEL = "unknown"


@dataclass(frozen=True)
class CompletedSale:
    card_id: int
    serial: str
    description: str
    sport: str
    lot: str
    channel: str
    sold_date: date
    price_cents: int  # after any partial refund
    net_cents: int  # what the sale brought in: after fees and labels when they are known
    cost_cents: int
    profit_cents: int
    days_to_sell: int | None  # from purchase to sale; None without a purchase date


def completed_sales(session: Session, date_from: date, date_to: date) -> list[CompletedSale]:
    """Cards sold between the dates (both included), oldest first."""
    sales = [_app_sale(item) for item in _app_sale_items(session, date_from, date_to)]
    sales += [_sheet_sale(card) for card in _cards_sold_before_the_app(session, date_from, date_to)]
    return sorted(sales, key=lambda sale: (sale.sold_date, sale.serial))


def net_cents(item: SaleItem) -> int:
    """What the sale brought in: after fees and labels for eBay; the price for sales we take ourselves."""
    received = item.price_cents if item.net_after_fees_cents is None else item.net_after_fees_cents
    return received - item.refunded_cents


def _app_sale_items(session: Session, date_from: date, date_to: date) -> list[SaleItem]:
    return list(
        session.scalars(
            select(SaleItem)
            .join(Sale)
            .where(
                Sale.sale_date.between(date_from, date_to),
                SaleItem.outcome == SaleItemOutcome.SOLD,
                or_(SaleItem.refunded_cents == 0, SaleItem.refunded_cents < SaleItem.price_cents),
            )
            .options(joinedload(SaleItem.sale), joinedload(SaleItem.card))
        )
    )


def _cards_sold_before_the_app(session: Session, date_from: date, date_to: date) -> list[Card]:
    return list(
        session.scalars(
            select(Card).where(Card.status == CardStatus.SOLD, Card.sheet_sold_date.between(date_from, date_to))
        )
    )


def _app_sale(item: SaleItem) -> CompletedSale:
    price = item.price_cents - item.refunded_cents
    return _completed(item.card, item.sale.channel.value, item.sale.sale_date, price, net_cents(item), item.cost_cents)


def _sheet_sale(card: Card) -> CompletedSale:
    channel = card.sold_channel.value if card.sold_channel else UNKNOWN_CHANNEL
    return _completed(
        card,
        channel,
        card.sheet_sold_date,
        card.sheet_sold_price_cents or 0,
        card.sheet_sold_net_cents or 0,
        card.cost_cents,
    )


def _completed(card: Card, channel: str, sold_date: date, price: int, net: int, cost: int) -> CompletedSale:
    return CompletedSale(
        card_id=card.id,
        serial=card.serial,
        description=card.description,
        sport=card.sport,
        lot=card.lot,
        channel=channel,
        sold_date=sold_date,
        price_cents=price,
        net_cents=net,
        cost_cents=cost,
        profit_cents=net - cost,
        days_to_sell=(sold_date - card.purchase_date).days if card.purchase_date else None,
    )
