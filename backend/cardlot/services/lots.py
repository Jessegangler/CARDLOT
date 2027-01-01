"""Each lot's money back against its cost (blueprint 7e, the lot tracker): did buying it pay off?"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import Row, Select, func, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Card, CardStatus, JournalEntry, JournalLine, Sale, SaleItem, SaleItemOutcome
from . import pile_prices
from .card_names import name_key, same_name
from .completed_sales import net_cents, sheet_net_cents
from .lot_history import CameFrom, came_from
from .lot_shares import LotShare, lot_shares
from .trades import TradedOut, traded_out

IN_STOCK_STATUSES = (CardStatus.HOLD, CardStatus.LISTED, CardStatus.AT_GRADER, CardStatus.WITH_SELLER)
WRITTEN_OFF = (CardStatus.LOST, CardStatus.GIVEN_AWAY)
# The cost of these cards went out with the sale; cancelled and returned ones are back in stock.
GONE_OUTCOMES = (SaleItemOutcome.SOLD, SaleItemOutcome.LOST_OR_REFUNDED)


@dataclass(frozen=True)
class LotFigures:
    lot: str
    bought_on: date | None  # the first purchase date in the lot
    cards_sold: int  # or traded away
    cards_lost: int  # or given away
    cards_in_stock: int
    cost_cents: int  # the whole lot: sold, lost and still here, with the fees paid when buying and low_value_cost_cents
    logged_paid_cents: int  # what its logged cards were bought for, without the fees when buying and later grading
    grading_cents: int  # what grading its cards cost since, also of the ones that are sold
    low_value_cost_cents: int  # the part of it that is in low-value cards, never logged one by one (lot_shares.py)
    low_value_cards: int | None  # how many those are, when somebody counted them
    low_value_worth_cents: int  # what those may bring in, at what low-value cards sold for so far; else their cost
    received_cents: int  # what its sales brought in, after fees, and what its traded cards counted for
    in_stock_cost_cents: int
    listed_value_cents: int  # asking prices of its cards that are listed now
    paid_back_on: date | None  # the day the money received passed the whole cost
    part_of: str | None  # the lot it was split off from
    part_of_bought_cents: int | None  # what that one was bought for
    sales_missing: int  # sold cards whose sale is not recorded, so received_cents is too low


def lot_figures(session: Session) -> list[LotFigures]:
    """Every named lot, by name. One can have only low-value cards."""
    items_by_card: dict[int, list[Row]] = defaultdict(list)
    for item in session.execute(_gone_items()):
        items_by_card[item.card_id].append(item)
    trades_by_card: dict[int, list[TradedOut]] = defaultdict(list)
    for out in traded_out(session):
        trades_by_card[out.card.id].append(out)
    cards_by_lot: dict[str, list[Row]] = defaultdict(list)
    for card in session.execute(_cards_in_lots()):
        cards_by_lot[card.lot].append(card)
    shares = lot_shares(session)
    grading = _grading_by_card(session)
    origins, months = came_from(session), pile_prices.sold_by_month(session)
    with_cards = {name_key(lot) for lot in cards_by_lot}
    only_shares = [share.lot for key, share in shares.items() if share.cost_cents and key not in with_cards]
    return [
        _figures(
            lot,
            cards_by_lot[lot],
            items_by_card,
            trades_by_card,
            grading,
            shares.get(name_key(lot)),
            months,
            origins.get(name_key(lot)),
        )
        for lot in sorted([*cards_by_lot, *only_shares], key=str.lower)
    ]


def _gone_items() -> Select:
    """Only the columns the figures need: loading whole records is slow with many sales (#480)."""
    return (
        select(
            SaleItem.card_id,
            SaleItem.outcome,
            SaleItem.price_cents,
            SaleItem.cost_cents,
            SaleItem.refunded_cents,
            SaleItem.net_after_fees_cents,
            SaleItem.refund_fees_cents,
            SaleItem.owner_cents,
            Sale.sale_date,
        )
        .join(Sale)
        .where(SaleItem.outcome.in_(GONE_OUTCOMES))
    )


def _cards_in_lots() -> Select:
    return (
        select(
            Card.id,
            Card.lot,
            Card.status,
            Card.cost_cents,
            Card.purchase_fees_cents,
            Card.group_count,
            Card.purchase_date,
            Card.listed_price_cents,
            Card.sheet_sold_date,
            Card.sheet_sold_price_cents,
            Card.sheet_sold_net_cents,
        )
        .where(Card.lot != "", ~Card.is_someone_elses)
        .order_by(Card.id)
    )


@dataclass(frozen=True)
class LotDate:
    day: date | None  # None when nobody knows, or when the lot mixes dates
    has_dates: bool


def lot_date(session: Session, lot: str) -> LotDate:
    """The day a lot was bought, going by its cards. A card that joins the lot must have it (``check_lot_date``)."""
    dated = select(Card.lot, Card.purchase_date).where(Card.lot != "", Card.purchase_date.is_not(None)).distinct()
    days = {day for name, day in session.execute(dated) if same_name(name, lot)}
    return LotDate(min(days) if len(days) == 1 else None, bool(days))


def check_lot_date(session: Session, lot: str, purchase_date: date | None, card_id: int | None = None) -> None:
    """A lot is one purchase, so cards bought on different dates are never in the same one. Raises when a card bought
    on ``purchase_date`` does not belong in ``lot``. ``card_id`` is that card, if it is saved already. Unknown dates
    are let through. Lots from the inventory sheet can mix dates; they stay as they are until a card in them changes."""
    if not lot or purchase_date is None:
        return
    others = select(Card.lot, Card.purchase_date).where(Card.lot != "", Card.purchase_date != purchase_date).distinct()
    if card_id is not None:
        others = others.where(Card.id != card_id)
    for other_lot, other_date in session.execute(others):
        if same_name(other_lot, lot):
            raise BookkeepingError(
                f'The lot "{other_lot}" has cards bought on {other_date}, and this one was bought on {purchase_date}. '
                "Cards bought on different dates can't be in the same lot."
            )


def _figures(
    lot: str,
    cards: list[Row],
    items_by_card: dict[int, list[Row]],
    trades_by_card: dict[int, list[TradedOut]],
    grading: dict[int, int],
    share: LotShare | None,
    months: list[pile_prices.MonthSold],
    origin: CameFrom | None,
) -> LotFigures:
    items = [item for card in cards for item in items_by_card.get(card.id, [])]
    trades = [out for card in cards for out in trades_by_card.get(card.id, [])]
    with_sale = {card.id for card in cards if card.id in items_by_card or card.id in trades_by_card}
    sheet_sold = [card for card in cards if _sold_before_the_app(card)]
    in_stock = [card for card in cards if card.status in IN_STOCK_STATUSES]
    # A sold or lost card keeps its cost on the card, so count it once: from its sale or trade when it has one.
    kept_cost = sum(card.cost_cents for card in cards if card.status in IN_STOCK_STATUSES or card.id not in with_sale)
    fees = sum(card.purchase_fees_cents or 0 for card in cards)
    low_value_cost = share.cost_cents if share else 0
    cards_cost = kept_cost + sum(item.cost_cents for item in items) + sum(out.cost_cents for out in trades)
    cost = cards_cost + fees + low_value_cost
    graded = sum(grading.get(card.id, 0) for card in cards)
    counted = share.cards if share and low_value_cost else None
    worth = None if counted is None else pile_prices.worth_cents(months, counted)
    receipts = [(item.sale_date, net_cents(item)) for item in items]
    receipts += [(out.trade_date, out.price_cents) for out in trades]
    receipts += [(card.sheet_sold_date, sheet_net_cents(card)) for card in sheet_sold]
    return LotFigures(
        lot=lot,
        bought_on=min((card.purchase_date for card in cards if card.purchase_date), default=None),
        cards_sold=sum(item.outcome == SaleItemOutcome.SOLD for item in items) + len(trades) + len(sheet_sold),
        cards_lost=sum(item.outcome == SaleItemOutcome.LOST_OR_REFUNDED for item in items)
        + sum(card.group_count for card in cards if card.status in WRITTEN_OFF and card.id not in with_sale),
        cards_in_stock=sum(card.group_count for card in in_stock),
        cost_cents=cost,
        logged_paid_cents=cards_cost - graded,
        grading_cents=graded,
        low_value_cost_cents=low_value_cost,
        low_value_cards=counted,
        low_value_worth_cents=low_value_cost if worth is None else worth,
        part_of=origin.lot if origin else None,
        part_of_bought_cents=origin.bought_cents if origin else None,
        received_cents=sum(amount for _day, amount in receipts),
        in_stock_cost_cents=sum(card.cost_cents for card in in_stock),
        listed_value_cents=sum(card.listed_price_cents or 0 for card in in_stock if card.status == CardStatus.LISTED),
        paid_back_on=_paid_back_on(receipts, cost),
        sales_missing=sum(
            card.status == CardStatus.SOLD and card.id not in with_sale and not _sold_before_the_app(card)
            for card in cards
        ),
    )


def _grading_by_card(session: Session) -> dict[int, int]:
    """The grading fees and shipping that are in each card's cost."""
    fees = (
        select(JournalLine.card_id, func.sum(JournalLine.debit_cents))
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalLine.is_grading, JournalEntry.reversed_by_entry_id.is_(None))
        .group_by(JournalLine.card_id)
    )
    return {card_id: cents for card_id, cents in session.execute(fees)}


def _paid_back_on(receipts: list[tuple[date, int]], cost: int) -> date | None:
    received = 0
    for day, amount in sorted(receipts):
        received += amount
        if received >= cost:
            return day
    return None


def _sold_before_the_app(card: Row) -> bool:
    return card.status == CardStatus.SOLD and card.sheet_sold_date is not None
