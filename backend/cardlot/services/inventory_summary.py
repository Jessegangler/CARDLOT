"""Figures for the inventory dashboard (GET /api/inventory/summary), worked out from the cards and sales on record.

A bulk-lot group counts as its number of cards. A figure that cannot be known yet (no sales, no cards) is None,
so the screen can show a dash instead of a misleading zero.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus, Channel, SaleItem, ShowStatus, WhatnotShow
from .completed_sales import CompletedSale, completed_sales
from .grading import cards_out, open_submissions
from .lots import GONE_OUTCOMES, IN_STOCK_STATUSES, LotFigures, lot_figures
from .low_value_cards import Pool, pool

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
class GradingReturn:
    """The next cards due back from a grader, late or not."""

    grader: str
    expected_return: date
    cards: int


@dataclass(frozen=True)
class NextShow:
    """The first Whatnot show whose results aren't saved yet: coming up, or waiting for its results."""

    id: int
    name: str
    show_date: date
    cards: int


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
    cost_in_stock_cents: int  # the low-value cards included
    low_value: Pool  # counted apart, so they do not swamp the figures per card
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
    next_grading_return: GradingReturn | None
    next_show: NextShow | None


def inventory_summary(session: Session, today: date) -> InventorySummary:
    cards = list(session.scalars(select(Card).order_by(Card.id)))
    stock = [card for card in cards if card.status in IN_STOCK_STATUSES and not card.is_someone_elses]
    listed = [card for card in stock if card.status == CardStatus.LISTED]
    ids_with_sale = set(session.scalars(select(SaleItem.card_id).where(SaleItem.outcome.in_(GONE_OUTCOMES))))
    recent_sales = completed_sales(session, today - timedelta(days=RECENT_SALES_DAYS), today)
    own_sales = [sale for sale in recent_sales if not sale.consigned]
    in_stock = _count(stock)
    low_value = pool(session)
    return InventorySummary(
        cards_in_stock=in_stock,
        cost_in_stock_cents=sum(card.cost_cents for card in stock) + low_value.cost_cents,
        low_value=low_value,
        cards_listed=_count(listed),
        listed_value_cents=sum(card.listed_price_cents or 0 for card in listed),
        listed_without_price=_count([card for card in listed if card.listed_price_cents is None]),
        sold_this_month=_sold_figures(completed_sales(session, today.replace(day=1), today)),
        sell_through_percent=_percent(len(own_sales), len(own_sales) + in_stock),
        average_days_to_sell=_average_days_to_sell(recent_sales),
        attention=_attention(cards, ids_with_sale, today),
        stock_by_age=_stock_by_age(stock, today),
        stock_by_sport=_stock_by_sport(stock),
        recently_added=[
            AddedCard(card.id, card.serial, card.description) for card in cards[: -RECENTLY_ADDED - 1 : -1]
        ],
        lot_returns=_lot_returns(lot_figures(session)),
        next_grading_return=_next_grading_return(session),
        next_show=_next_show(session),
    )


def _next_show(session: Session) -> NextShow | None:
    first = select(WhatnotShow).where(WhatnotShow.status == ShowStatus.OPEN).order_by(WhatnotShow.show_date)
    show = session.scalars(first.limit(1)).first()
    return NextShow(show.id, show.name, show.show_date, len(show.cards)) if show else None


def _next_grading_return(session: Session) -> GradingReturn | None:
    for submission in open_submissions(session):  # the first one due comes first
        if submission.expected_return:
            cards = _count([sent.card for sent in cards_out(submission)])
            return GradingReturn(submission.grader, submission.expected_return, cards)
    return None


def _sold_figures(sales: list[CompletedSale]) -> SoldFigures:
    return SoldFigures(
        cards=len(sales),
        sales_cents=sum(sale.price_cents for sale in sales),
        profit_cents=sum(sale.profit_cents for sale in sales),
    )


def _average_days_to_sell(sales: list[CompletedSale]) -> int | None:
    days = [sale.days_to_sell for sale in sales if sale.days_to_sell is not None]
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
                if card.sold_channel == Channel.WHATNOT
                and card.id not in ids_with_sale
                and card.sheet_sold_date is None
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


def _lot_returns(lots: list[LotFigures]) -> list[LotReturn]:
    """Each lot's money back so far against its whole cost, best first: -100% is nothing back yet, 0% is paid back.

    Lots with no card sold or lost are left out, and so are lots with a sold card whose sale is not recorded here (its
    sale was never filled in from the sheet, or it waits for a Whatnot payout): their return would look worse than
    it is.
    """
    returns = [
        LotReturn(lot.lot, round(100 * (lot.received_cents - lot.cost_cents) / lot.cost_cents))
        for lot in lots
        if (lot.cards_sold or lot.cards_lost) and lot.cost_cents and not lot.sales_missing
    ]
    return sorted(returns, key=lambda row: (-row.return_percent, row.lot))


def _count(cards: list[Card]) -> int:
    return sum(card.group_count for card in cards)


def _percent(part: int, whole: int) -> int | None:
    return round(100 * part / whole) if whole else None
