"""Figures for the inventory dashboard (GET /api/inventory/summary), worked out from the cards and sales on record.

A bulk-lot group counts as its number of cards. A figure that cannot be known yet (no sales, no cards) is None,
so the screen can show a dash instead of a misleading zero.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus, Channel, SaleItem, ShowStatus, WhatnotShow
from .completed_sales import CompletedSale, completed_sales
from .grading import cards_out, open_submissions
from .lots import GONE_OUTCOMES, IN_STOCK_STATUSES, LotFigures, lot_figures
from .low_value_cards import Pool, all_piles

RECENT_SALES_DAYS = 90
SLOW_LISTING_DAYS = 30
RECENTLY_ADDED = 4
# The last day of each age group; older cards fall in OLDEST_AGE.
AGE_GROUPS = ((30, "0-30 d"), (60, "31-60 d"), (90, "61-90 d"))
OLDEST_AGE = "90+ d"
UNKNOWN_AGE = "No date"
_OWN_STOCK = (Card.status.in_(IN_STOCK_STATUSES), ~Card.is_someone_elses)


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


@dataclass(frozen=True)
class ListedBetween:
    """Our own cards put up for sale in some dates: still up or sold, and how many of those sold. A card has one listed
    date, which goes when its listing ends, so a card taken down since is in neither."""

    listed: int
    sold: int


def listed_between(session: Session, date_from: date, date_to: date) -> ListedBetween:
    cards = func.coalesce(func.sum(Card.group_count), 0)
    counts = (
        select(Card.status, cards)
        .where(
            Card.status.in_((CardStatus.LISTED, CardStatus.SOLD)),
            ~Card.is_someone_elses,
            Card.listed_date.between(date_from, date_to),
        )
        .group_by(Card.status)
    )
    by_status = {status: count for status, count in session.execute(counts)}
    return ListedBetween(listed=sum(by_status.values()), sold=by_status.get(CardStatus.SOLD, 0))


def inventory_summary(session: Session, today: date) -> InventorySummary:
    in_stock, cost_cents = _stock(session, func.sum(Card.group_count), func.sum(Card.cost_cents))
    listed = Card.status == CardStatus.LISTED
    cards_listed, listed_value_cents = _stock(
        session, func.sum(Card.group_count), func.sum(Card.listed_price_cents), only=[listed]
    )
    (without_price,) = _stock(session, func.sum(Card.group_count), only=[listed, Card.listed_price_cents.is_(None)])
    month_start = today.replace(day=1)  # always within the recent sales
    recent_sales = completed_sales(session, today - timedelta(days=RECENT_SALES_DAYS), today)
    own_sales = [sale for sale in recent_sales if not sale.consigned]
    low_value = all_piles(session)
    return InventorySummary(
        cards_in_stock=in_stock,
        cost_in_stock_cents=cost_cents + low_value.cost_cents,
        low_value=low_value,
        cards_listed=cards_listed,
        listed_value_cents=listed_value_cents,
        listed_without_price=without_price,
        sold_this_month=_sold_figures([sale for sale in recent_sales if sale.sold_date >= month_start]),
        sell_through_percent=_percent(len(own_sales), len(own_sales) + in_stock),
        average_days_to_sell=_average_days_to_sell(recent_sales),
        attention=attention(session, today),
        stock_by_age=_stock_by_age(session, today),
        stock_by_sport=_stock_by_sport(session),
        recently_added=_recently_added(session),
        lot_returns=_lot_returns(lot_figures(session)),
        next_grading_return=_next_grading_return(session),
        next_show=_next_show(session),
    )


def _stock(session: Session, *totals: ColumnElement, only: Sequence[ColumnElement[bool]] = ()) -> list[int]:
    """Totals over our own cards in stock, added up by the database: loading every card is slow with many (#480)."""
    query = select(*[func.coalesce(total, 0) for total in totals]).where(*_OWN_STOCK, *only)
    return list(session.execute(query).one())


def _recently_added(session: Session) -> list[AddedCard]:
    newest = select(Card.id, Card.serial, Card.description).order_by(Card.id.desc()).limit(RECENTLY_ADDED)
    return [AddedCard(*row) for row in session.execute(newest)]


def _next_show(session: Session) -> NextShow | None:
    first = select(WhatnotShow).where(WhatnotShow.status == ShowStatus.OPEN).order_by(WhatnotShow.show_date)
    show = session.scalars(first.limit(1)).first()
    return NextShow(show.id, show.name, show.show_date, len(show.cards)) if show else None


def _next_grading_return(session: Session) -> GradingReturn | None:
    for submission in open_submissions(session):  # the first one due comes first
        if submission.expected_return:
            cards = sum(sent.card.group_count for sent in cards_out(submission))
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


def attention(session: Session, today: date) -> Attention:
    def count(*conditions: ColumnElement[bool]) -> int:
        return session.scalar(select(func.coalesce(func.sum(Card.group_count), 0)).where(*conditions))

    has_sale = select(SaleItem.id).where(SaleItem.card_id == Card.id, SaleItem.outcome.in_(GONE_OUTCOMES)).exists()
    return Attention(
        listed_too_long=count(
            Card.status == CardStatus.LISTED, Card.listed_date < today - timedelta(days=SLOW_LISTING_DAYS)
        ),
        hold_unassigned=count(Card.status == CardStatus.HOLD, Card.assigned_to == ""),
        at_grader=count(Card.status == CardStatus.AT_GRADER),
        # Whatnot results mark a card Sold; its sale is only recorded when the payout is imported (B3).
        whatnot_awaiting_payout=count(
            Card.status == CardStatus.SOLD,
            Card.sold_channel == Channel.WHATNOT,
            ~has_sale,
            Card.sheet_sold_date.is_(None),
        ),
    )


def _stock_by_age(session: Session, today: date) -> list[AgeGroup]:
    counts = dict.fromkeys([label for _last_day, label in AGE_GROUPS] + [OLDEST_AGE], 0)
    by_date = select(Card.purchase_date, func.sum(Card.group_count)).where(*_OWN_STOCK).group_by(Card.purchase_date)
    for purchase_date, cards in session.execute(by_date):
        label = _age_label(purchase_date, today)
        counts[label] = counts.get(label, 0) + cards
    return [AgeGroup(label, cards) for label, cards in counts.items()]


def _age_label(purchase_date: date | None, today: date) -> str:
    if purchase_date is None:
        return UNKNOWN_AGE
    days = (today - purchase_date).days
    return next((label for last_day, label in AGE_GROUPS if days <= last_day), OLDEST_AGE)


def _stock_by_sport(session: Session) -> list[SportStock]:
    by_sport = select(Card.sport, func.sum(Card.cost_cents)).where(*_OWN_STOCK).group_by(Card.sport)
    return [SportStock(*row) for row in sorted(session.execute(by_sport), key=lambda row: (-row[1], row[0]))]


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


def _percent(part: int, whole: int) -> int | None:
    return round(100 * part / whole) if whole else None
