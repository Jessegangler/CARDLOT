"""What a card show made (#233, #273): read from the books, so it follows every sale, undo and correction.

The stats page and the animated recap (#235) both use ``results``, so their figures are always the same.

A sale that was refunded later stays in the sales of the day, because it did happen there. What went back is in
``refunds``; the profit, the best sale and the money to arrive are what is left after it (#374).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    CardShow,
    CardShowBuy,
    CardShowSale,
    FeedMatch,
    JournalLine,
    LowValueMove,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
)
from . import problems, show_posting, show_table_fee
from .accounts import COST_OF_GOODS_SOLD, SALE_OF_GOODS, SALES_TAX, PaymentMethod
from .card_shows import (
    bought_cards,
    expected_cash_cents,
    sale_tax_cents,
    sale_total_cents,
    standing_buys,
    standing_sales,
    traded_cards,
)
from .show_changes import time_of

# These land in an account of ours later, where a line from the bank or a statement confirms them.
ARRIVES_LATER = (PaymentMethod.ZELLE.value, PaymentMethod.VENMO.value, PaymentMethod.PAYPAL.value)


@dataclass(frozen=True)
class Profit:
    """What our cards brought in after tax and refunds, sold or traded, minus what they cost. ``left_out`` cards aren't
    in it, because their cost isn't known: more low-value cards than the pile held, or a sale that isn't in the books
    yet."""

    cents: int
    left_out: int


def profit(session: Session, show: CardShow) -> Profit:
    sales = standing_sales(show)
    entry_ids = [sale.entry_id for sale in sales if sale.entry_id is not None]
    costs = select(Sale.entry_id, func.sum(SaleItem.cost_cents + SaleItem.owner_cents)).join(
        SaleItem, SaleItem.sale_id == Sale.id
    )
    costs = costs.where(Sale.entry_id.in_(entry_ids)).group_by(Sale.entry_id)
    card_costs = {entry_id: cost for entry_id, cost in session.execute(costs)}
    moves = select(LowValueMove.entry_id, func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents))
    moves = moves.where(LowValueMove.entry_id.in_(entry_ids)).group_by(LowValueMove.entry_id)
    from_pile = {entry_id: (-cards, -cost) for entry_id, cards, cost in session.execute(moves)}

    records = _sale_records(session, sales)
    made = left_out = 0
    for sale in sales:
        if sale.entry_id is None:
            left_out += sum(line.count for line in sale.lines)
            continue
        made += sum(line.price_cents for line in sale.lines if line.card_id) - card_costs.get(sale.entry_id, 0)
        pile = [line for line in sale.lines if line.card_id is None]
        sold, (had, cost) = sum(line.count for line in pile), from_pile.get(sale.entry_id, (0, 0))
        if sold > had:
            left_out += sold
        else:
            made += sum(line.price_cents for line in pile) - cost
        if (record := records.get(sale.entry_id)) is not None:
            made -= _lost_to_refunds(record.items if sold > had else [*record.items, *record.pile_items])
    # A trade sells our card for what it counted for. A plain buy has neither account.
    for traded in standing_buys(show):
        for line in traded.entry.lines:
            if line.account.books_as in (SALE_OF_GOODS, COST_OF_GOODS_SOLD):
                made += line.credit_cents - line.debit_cents
    return Profit(made, left_out)


def _lost_to_refunds(items: Iterable[SaleItem | SalePileItem]) -> int:
    """What went back to the buyers, less the cost of the cards that are in stock again."""
    return sum(item.refunded_cents - problems.returned_cost_cents(item) for item in items)


def _sale_records(session: Session, sales: list[CardShowSale]) -> dict[int, Sale]:
    """The sale behind each entry, which knows what was refunded."""
    entry_ids = [sale.entry_id for sale in sales if sale.entry_id is not None]
    return {sale.entry_id: sale for sale in session.scalars(select(Sale).where(Sale.entry_id.in_(entry_ids)))}


def _refunded_cents(record: Sale | None) -> int:
    """What the buyer got back, sales tax included."""
    if record is None:
        return 0
    price_cents = sum(item.refunded_cents for item in [*record.items, *record.pile_items])
    return price_cents + problems.refunded_tax_cents(record)


@dataclass(frozen=True)
class Paid:
    payment_method: str
    count: int
    cents: int


@dataclass(frozen=True)
class SalesTotals:
    count: int
    cards: int
    from_inventory: int
    from_pile: int
    total_cents: int  # what the buyers handed over
    tax_cents: int
    net_cents: int
    paid: list[Paid]


@dataclass(frozen=True)
class RefundTotals:
    """Refunds on the sales of this show, whenever they were given."""

    count: int  # sales
    total_cents: int  # what the buyers got back, tax included
    left_cents: int  # of everything the buyers handed over


@dataclass(frozen=True)
class BuyTotals:
    count: int
    cards: int
    total_cents: int
    paid: list[Paid]


@dataclass(frozen=True)
class TradeTotals:
    count: int
    cards_out: int
    cards_in: int
    even: int
    they_paid: int
    we_paid: int
    cash_in_cents: int
    cash_out_cents: int
    value_out_cents: int  # what our cards counted for, with the tax in it
    tax_cents: int


@dataclass(frozen=True)
class BestSale:
    description: str
    serial: str
    price_cents: int
    profit_cents: int


@dataclass(frozen=True)
class BestPickup:
    description: str
    serial: str
    cost_cents: int


@dataclass(frozen=True)
class BestHour:
    starts_at: datetime
    sales: int
    total_cents: int


@dataclass(frozen=True)
class CashCount:
    """The last two are empty until the show is finished."""

    start_cents: int
    expected_cents: int
    counted_cents: int | None
    difference_cents: int | None


@dataclass(frozen=True)
class Results:
    people: int
    sales: SalesTotals
    refunds: RefundTotals | None
    buys: BuyTotals
    trades: TradeTotals
    profit_cents: int  # after refunds, before the table fee
    table_fee: show_table_fee.TableFee | None
    cards_without_cost: int
    best_sale: BestSale | None
    best_pickup: BestPickup | None
    best_hour: BestHour | None
    cash: CashCount
    waiting_entries: int
    money_to_arrive: list[Paid]
    previous_show_id: int | None


def results(session: Session, show: CardShow) -> Results:
    sold, booked = standing_sales(show), standing_buys(show)
    trades = [each for each in booked if traded_cards(each)]
    buys = [each for each in booked if each not in trades]
    made = profit(session, show)
    records = _sale_records(session, sold)
    counted, expected = show.counted_cash_cents, expected_cash_cents(show)
    return Results(
        people=len(sold) + len(booked),
        sales=_sales_totals(sold),
        refunds=_refund_totals(sold, records),
        buys=BuyTotals(
            count=len(buys),
            cards=sum(each.pile_count or len(bought_cards(each)) or 1 for each in buys),
            total_cents=sum(each.price_cents for each in buys),
            paid=_by_way_of_paying((each.payment_method, each.price_cents) for each in buys),
        ),
        trades=_trade_totals(trades),
        profit_cents=made.cents,
        table_fee=show_table_fee.table_fee(session, show),
        cards_without_cost=made.left_out,
        best_sale=_best_sale(session, sold),
        best_pickup=_best_pickup(booked),
        best_hour=_best_hour(sold),
        cash=CashCount(show.start_cash_cents, expected, counted, None if counted is None else counted - expected),
        waiting_entries=len(show_posting.waiting(session, show)),
        money_to_arrive=_by_way_of_paying(
            (sale.payment_method, sale_total_cents(sale) - _refunded_cents(records.get(sale.entry_id)))
            for sale in unconfirmed_sales(session, sold)
        ),
        previous_show_id=_previous_show_id(session, show),
    )


def _sales_totals(sales: list[CardShowSale]) -> SalesTotals:
    lines = [line for sale in sales for line in sale.lines]
    cards = sum(line.count for line in lines)
    from_inventory = sum(line.count for line in lines if line.card_id is not None)
    total, tax = sum(map(sale_total_cents, sales)), sum(map(sale_tax_cents, sales))
    paid = _by_way_of_paying((sale.payment_method, sale_total_cents(sale)) for sale in sales)
    return SalesTotals(len(sales), cards, from_inventory, cards - from_inventory, total, tax, total - tax, paid)


def _refund_totals(sales: list[CardShowSale], records: dict[int, Sale]) -> RefundTotals | None:
    refunded = [cents for sale in sales if (cents := _refunded_cents(records.get(sale.entry_id)))]
    if not refunded:
        return None
    return RefundTotals(len(refunded), sum(refunded), sum(map(sale_total_cents, sales)) - sum(refunded))


def _trade_totals(trades: list[CardShowBuy]) -> TradeTotals:
    they_paid = sum(1 for each in trades if each.received_cents)
    we_paid = sum(1 for each in trades if each.price_cents)
    tax = sum(_credited(each, SALES_TAX) for each in trades)
    return TradeTotals(
        count=len(trades),
        cards_out=sum(len(traded_cards(each)) for each in trades),
        cards_in=sum(len(bought_cards(each)) for each in trades),
        even=len(trades) - they_paid - we_paid,
        they_paid=they_paid,
        we_paid=we_paid,
        cash_in_cents=sum(each.received_cents for each in trades),
        cash_out_cents=sum(each.price_cents for each in trades),
        value_out_cents=sum(_credited(each, SALE_OF_GOODS) for each in trades) + tax,
        tax_cents=tax,
    )


def _credited(row: CardShowBuy, account_code: str) -> int:
    return sum(line.credit_cents for line in row.entry.lines if line.account.books_as == account_code)


def _by_way_of_paying(amounts: Iterable[tuple[str, int]]) -> list[Paid]:
    """Cash first, then as they are listed everywhere else."""
    counts, cents = Counter(), Counter()
    for method, amount in amounts:
        counts[method] += 1
        cents[method] += amount
    order = [PaymentMethod.SHOW_CASH, *PaymentMethod]
    place = {method.value: number for number, method in enumerate(order)}
    ordered = sorted(counts, key=lambda method: (place.get(method, len(order)), method))
    return [Paid(method, counts[method], cents[method]) for method in ordered]


def _best_sale(session: Session, sales: list[CardShowSale]) -> BestSale | None:
    """The card that sold for the most, without the tax and what was refunded. A sale that didn't last is no best sale.
    Cards from the pile have no title of their own."""
    kept_cents = SaleItem.price_cents - SaleItem.refunded_cents
    items = select(SaleItem).join(Sale).where(Sale.entry_id.in_([sale.entry_id for sale in sales]))
    items = items.where(SaleItem.outcome == SaleItemOutcome.SOLD, kept_cents > 0)
    best = session.scalars(items.order_by(kept_cents.desc(), SaleItem.id)).first()
    if best is None:
        return None
    card, price = best.card, best.price_cents - best.refunded_cents
    return BestSale(card.description, card.serial, price, price - best.cost_cents - best.owner_cents)


def _best_pickup(rows: list[CardShowBuy]) -> BestPickup | None:
    """The priciest card we brought home, bought or traded for."""
    lines: list[JournalLine] = [line for row in rows for line in bought_cards(row)]
    best = max(lines, key=lambda line: line.debit_cents, default=None)
    return best and BestPickup(best.card.description, best.card.serial, best.debit_cents)


def _best_hour(sales: list[CardShowSale]) -> BestHour | None:
    counts, cents = Counter(), Counter()
    for sale in sales:
        hour = time_of(sale).replace(minute=0, second=0, microsecond=0)
        counts[hour] += 1
        cents[hour] += sale_total_cents(sale)
    best = max(cents, key=lambda hour: (cents[hour], counts[hour]), default=None)
    return best and BestHour(best, counts[best], cents[best])


def unconfirmed_sales(session: Session, sales: list[CardShowSale]) -> list[CardShowSale]:
    """Paid by Venmo, Zelle or PayPal, and not matched to a line from the bank or a statement yet. Nobody waits for
    money that was given back in full."""
    seen = set(session.scalars(select(FeedMatch.entry_id).where(FeedMatch.entry_id.in_([s.entry_id for s in sales]))))
    records = _sale_records(session, sales)
    return [
        sale
        for sale in sales
        if sale.payment_method in ARRIVES_LATER
        and sale.entry_id not in seen
        and _refunded_cents(records.get(sale.entry_id)) < sale_total_cents(sale)
    ]


def _previous_show_id(session: Session, show: CardShow) -> int | None:
    before = select(CardShow.id).where(CardShow.closed_at.is_not(None), CardShow.id != show.id)
    if show.closed_at is not None:
        before = before.where(CardShow.closed_at < show.closed_at)
    return session.scalars(before.order_by(CardShow.closed_at.desc())).first()
