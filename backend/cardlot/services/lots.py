"""Each lot's money back against its cost (blueprint 7e, the lot tracker): did buying it pay off?"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from ..errors import BookkeepingError
from ..models import Card, CardStatus, JournalEntry, JournalLine, SaleItem, SaleItemOutcome
from .card_names import name_key, same_name
from .completed_sales import net_cents, sheet_net_cents
from .lot_shares import LotShare, lot_shares

IN_STOCK_STATUSES = (CardStatus.HOLD, CardStatus.LISTED, CardStatus.AT_GRADER, CardStatus.WITH_SELLER)
# The cost of these cards went out with the sale; cancelled and returned ones are back in stock.
GONE_OUTCOMES = (SaleItemOutcome.SOLD, SaleItemOutcome.LOST_OR_REFUNDED)


@dataclass(frozen=True)
class LotFigures:
    lot: str
    bought_on: date | None  # the first purchase date in the lot
    cards_sold: int
    cards_lost: int
    cards_in_stock: int
    cost_cents: int  # the whole lot: sold, lost and still here, with the fees paid when buying and low_value_cost_cents
    logged_paid_cents: int  # what its logged cards were bought for, without the fees when buying and later grading
    low_value_cost_cents: int  # the part of it that is in low-value cards, never logged one by one (lot_shares.py)
    low_value_cards: int | None  # how many those are, when somebody counted them
    received_cents: int  # what its sales brought in, after fees
    in_stock_cost_cents: int
    listed_value_cents: int  # asking prices of its cards that are listed now
    paid_back_on: date | None  # the day the money received passed the whole cost
    sales_missing: int  # sold cards whose sale is not recorded, so received_cents is too low


def lot_figures(session: Session) -> list[LotFigures]:
    """Every named lot, by name. One can have only low-value cards."""
    items_by_card: dict[int, list[SaleItem]] = defaultdict(list)
    gone = select(SaleItem).where(SaleItem.outcome.in_(GONE_OUTCOMES)).options(joinedload(SaleItem.sale))
    for item in session.scalars(gone):
        items_by_card[item.card_id].append(item)
    cards_by_lot: dict[str, list[Card]] = defaultdict(list)
    for card in session.scalars(select(Card).where(Card.lot != "").order_by(Card.id)):
        if not card.is_someone_elses:
            cards_by_lot[card.lot].append(card)
    shares = lot_shares(session)
    grading = _grading_by_card(session)
    with_cards = {name_key(lot) for lot in cards_by_lot}
    only_shares = [share.lot for key, share in shares.items() if share.cost_cents and key not in with_cards]
    return [
        _figures(lot, cards_by_lot[lot], items_by_card, grading, shares.get(name_key(lot)))
        for lot in sorted([*cards_by_lot, *only_shares], key=str.lower)
    ]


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
    cards: list[Card],
    items_by_card: dict[int, list[SaleItem]],
    grading: dict[int, int],
    share: LotShare | None,
) -> LotFigures:
    items = [item for card in cards for item in items_by_card.get(card.id, [])]
    sheet_sold = [card for card in cards if _sold_before_the_app(card)]
    in_stock = [card for card in cards if card.status in IN_STOCK_STATUSES]
    # A sold or lost card keeps its cost on the card, so count it once: from its sale when it has one.
    kept_cost = sum(
        card.cost_cents for card in cards if card.status in IN_STOCK_STATUSES or card.id not in items_by_card
    )
    fees = sum(card.purchase_fees_cents or 0 for card in cards)
    low_value_cost = share.cost_cents if share else 0
    cards_cost = kept_cost + sum(item.cost_cents for item in items)
    cost = cards_cost + fees + low_value_cost
    receipts = [(item.sale.sale_date, net_cents(item)) for item in items]
    receipts += [(card.sheet_sold_date, sheet_net_cents(card)) for card in sheet_sold]
    return LotFigures(
        lot=lot,
        bought_on=min((card.purchase_date for card in cards if card.purchase_date), default=None),
        cards_sold=sum(item.outcome == SaleItemOutcome.SOLD for item in items) + len(sheet_sold),
        cards_lost=sum(item.outcome == SaleItemOutcome.LOST_OR_REFUNDED for item in items)
        + sum(card.status == CardStatus.LOST and card.id not in items_by_card for card in cards),
        cards_in_stock=sum(card.group_count for card in in_stock),
        cost_cents=cost,
        logged_paid_cents=cards_cost - sum(grading.get(card.id, 0) for card in cards),
        low_value_cost_cents=low_value_cost,
        low_value_cards=share.cards if share and low_value_cost else None,
        received_cents=sum(amount for _day, amount in receipts),
        in_stock_cost_cents=sum(card.cost_cents for card in in_stock),
        listed_value_cents=sum(card.listed_price_cents or 0 for card in in_stock if card.status == CardStatus.LISTED),
        paid_back_on=_paid_back_on(receipts, cost),
        sales_missing=sum(
            card.status == CardStatus.SOLD and card.id not in items_by_card and not _sold_before_the_app(card)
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


def _sold_before_the_app(card: Card) -> bool:
    return card.status == CardStatus.SOLD and card.sheet_sold_date is not None
