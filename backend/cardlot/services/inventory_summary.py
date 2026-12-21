"""Figures for the inventory dashboard (GET /api/inventory/summary), worked out from the cards and sales on record.

A bulk-lot group counts as its number of cards. A figure that cannot be known yet (no sales, no cards) is None,
so the screen can show a dash instead of a misleading zero.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from ..models import Card, CardStatus, Channel, Sale, SaleItem, SaleItemOutcome

IN_STOCK_STATUSES = (CardStatus.HOLD, CardStatus.LISTED, CardStatus.AT_GRADER)
# The cost of these cards went out with the sale; cancelled and returned ones are back in stock.
GONE_OUTCOMES = (SaleItemOutcome.SOLD, SaleItemOutcome.LOST_OR_REFUNDED)
RECENT_SALES_DAYS = 90
SLOW_LISTING_DAYS = 30
RECENTLY_ADDED = 4
# The last day of each age group; older cards fall in OLDEST_AGE.
AGE_GROUPS = ((30, "0-30 d"), (60, "31-60 d"), (90, "61-90 d"))
OLDEST_AGE = "90+ d"
UNKNOWN_AGE = "No date"


@dataclass(frozen=True)
class SoldFigures:
    cards: int
    sales_cents: int
    profit_cents: int


@dataclass(frozen=True)
class Attention:
    listed_too_long: int
    hold_unassigned: int
    at_grader: int
    whatnot_awaiting_payout: int


@dataclass(frozen=True)
class AgeGroup:
    label: str
    cards: int


@dataclass(frozen=True)
class SportStock:
    sport: str  # empty when the card has no sport filled in
    cost_cents: int


@dataclass(frozen=True)
class AddedCard:
    id: int
    serial: str
    description: str


@dataclass(frozen=True)
class LotReturn:
    lot: str
    return_percent: int


@dataclass(frozen=True)
class InventorySummary:
    cards_in_stock: int
    cost_in_stock_cents: int
    cards_listed: int
    listed_value_cents: int
    listed_without_price: int
    sold_this_month: SoldFigures
    sell_through_percent: int | None
    average_days_to_sell: int | None
    attention: Attention
    stock_by_age: list[AgeGroup]
    stock_by_sport: list[SportStock]
    recently_added: list[AddedCard]
    lot_returns: list[LotReturn]


def inventory_summary(session: Session, today: date) -> InventorySummary:
    cards = list(session.scalars(select(Card).order_by(Card.id)))
    stock = [card for card in cards if card.status in IN_STOCK_STATUSES]
    listed = [card for card in stock if card.status == CardStatus.LISTED]
    gone_items = list(session.scalars(select(SaleItem).where(SaleItem.outcome.in_(GONE_OUTCOMES))))
    recent_sales = _completed_sales(session, today - timedelta(days=RECENT_SALES_DAYS), today)
    in_stock = _count(stock)
    return InventorySummary(
        cards_in_stock=in_stock,
        cost_in_stock_cents=sum(card.cost_cents for card in stock),
        cards_listed=_count(listed),
        listed_value_cents=sum(card.listed_price_cents or 0 for card in listed),
        listed_without_price=_count([card for card in listed if card.listed_price_cents is None]),
        sold_this_month=_sold_figures(_completed_sales(session, today.replace(day=1), today)),
        sell_through_percent=_percent(len(recent_sales), len(recent_sales) + in_stock),
        average_days_to_sell=_average_days_to_sell(recent_sales),
        attention=_attention(cards, {item.card_id for item in gone_items}, today),
        stock_by_age=_stock_by_age(stock, today),
        stock_by_sport=_stock_by_sport(stock),
        recently_added=[
            AddedCard(card.id, card.serial, card.description) for card in cards[: -RECENTLY_ADDED - 1 : -1]
        ],
        lot_returns=_lot_returns(cards, gone_items),
    )


def _completed_sales(session: Session, date_from: date, date_to: date) -> list[SaleItem]:
    """Cards sold between the dates, without cancelled, returned or fully refunded ones."""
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


def _net_cents(item: SaleItem) -> int:
    """What the sale brought in: after fees and labels for eBay; the price for sales we take ourselves."""
    received = item.price_cents if item.net_after_fees_cents is None else item.net_after_fees_cents
    return received - item.refunded_cents


def _sold_figures(items: list[SaleItem]) -> SoldFigures:
    return SoldFigures(
        cards=len(items),
        sales_cents=sum(item.price_cents - item.refunded_cents for item in items),
        profit_cents=sum(_net_cents(item) - item.cost_cents for item in items),
    )


def _average_days_to_sell(items: list[SaleItem]) -> int | None:
    days = [(item.sale.sale_date - item.card.purchase_date).days for item in items if item.card.purchase_date]
    return round(sum(days) / len(days)) if days else None


def _attention(cards: list[Card], ids_with_sale: set[int], today: date) -> Attention:
    listed_before = today - timedelta(days=SLOW_LISTING_DAYS)

    def with_status(status: CardStatus) -> list[Card]:
        return [card for card in cards if card.status == status]

    return Attention(
        listed_too_long=_count(
            [card for card in with_status(CardStatus.LISTED) if card.listed_date and card.listed_date < listed_before]
        ),
        hold_unassigned=_count([card for card in with_status(CardStatus.HOLD) if not card.assigned_to]),
        at_grader=_count(with_status(CardStatus.AT_GRADER)),
        # Whatnot results mark a card Sold; its sale is only recorded when the payout is imported (B3).
        whatnot_awaiting_payout=_count(
            [
                card
                for card in with_status(CardStatus.SOLD)
                if card.sold_channel == Channel.WHATNOT and card.id not in ids_with_sale
            ]
        ),
    )


def _stock_by_age(stock: list[Card], today: date) -> list[AgeGroup]:
    counts = dict.fromkeys([label for _last_day, label in AGE_GROUPS] + [OLDEST_AGE], 0)
    for card in stock:
        label = _age_label(card.purchase_date, today)
        counts[label] = counts.get(label, 0) + card.group_count
    return [AgeGroup(label, cards) for label, cards in counts.items()]


def _age_label(purchase_date: date | None, today: date) -> str:
    if purchase_date is None:
        return UNKNOWN_AGE
    days = (today - purchase_date).days
    return next((label for last_day, label in AGE_GROUPS if days <= last_day), OLDEST_AGE)


def _stock_by_sport(stock: list[Card]) -> list[SportStock]:
    costs: dict[str, int] = defaultdict(int)
    for card in stock:
        costs[card.sport] += card.cost_cents
    return [SportStock(sport, cost) for sport, cost in sorted(costs.items(), key=lambda row: (-row[1], row[0]))]


def _lot_returns(cards: list[Card], gone_items: list[SaleItem]) -> list[LotReturn]:
    """Each lot's money back so far against its whole cost, best first: -100% is nothing back yet, 0% is paid back.

    Lots with no recorded sale are left out, and so are lots with a sold card whose sale is not recorded here (sold
    before go-live, or waiting for a Whatnot payout): their return would look worse than it is.
    """
    items_by_card: dict[int, list[SaleItem]] = defaultdict(list)
    for item in gone_items:
        items_by_card[item.card_id].append(item)
    cards_by_lot: dict[str, list[Card]] = defaultdict(list)
    for card in cards:
        if card.lot:
            cards_by_lot[card.lot].append(card)

    returns = []
    for lot, lot_cards in cards_by_lot.items():
        items = [item for card in lot_cards for item in items_by_card[card.id]]
        sale_missing = any(card.status == CardStatus.SOLD and not items_by_card[card.id] for card in lot_cards)
        if not items or sale_missing:
            continue
        # A sold or lost card keeps its cost on the card, so count it once: from its sale when it has one.
        kept_cost = sum(
            card.cost_cents for card in lot_cards if card.status in IN_STOCK_STATUSES or not items_by_card[card.id]
        )
        cost = kept_cost + sum(item.cost_cents for item in items)
        return_percent = _percent(sum(_net_cents(item) for item in items) - cost, cost)
        if return_percent is not None:
            returns.append(LotReturn(lot, return_percent))
    return sorted(returns, key=lambda row: (-row.return_percent, row.lot))


def _count(cards: list[Card]) -> int:
    return sum(card.group_count for card in cards)


def _percent(part: int, whole: int) -> int | None:
    return round(100 * part / whole) if whole else None
