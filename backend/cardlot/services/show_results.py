"""What a card show made (#233): read from the books, so it follows every sale, undo and correction."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import CardShow, LowValueMove, Sale, SaleItem
from .accounts import COST_OF_GOODS_SOLD, SALE_OF_GOODS
from .card_shows import standing_buys, standing_sales


@dataclass(frozen=True)
class Profit:
    """What our cards brought in after tax, sold or traded, minus what they cost. ``left_out`` cards aren't in it,
    because their cost isn't known: more low-value cards than the pile held, or a sale that isn't in the books yet."""

    cents: int
    left_out: int


def profit(session: Session, show: CardShow) -> Profit:
    sales = standing_sales(show)
    entry_ids = [sale.entry_id for sale in sales if sale.entry_id is not None]
    costs = select(Sale.entry_id, func.sum(SaleItem.cost_cents)).join(SaleItem, SaleItem.sale_id == Sale.id)
    costs = costs.where(Sale.entry_id.in_(entry_ids)).group_by(Sale.entry_id)
    card_costs = {entry_id: cost for entry_id, cost in session.execute(costs)}
    moves = select(LowValueMove.entry_id, func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents))
    moves = moves.where(LowValueMove.entry_id.in_(entry_ids)).group_by(LowValueMove.entry_id)
    from_pile = {entry_id: (-cards, -cost) for entry_id, cards, cost in session.execute(moves)}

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
    # A trade sells our card for what it counted for. A plain buy has neither account.
    for traded in standing_buys(show):
        for line in traded.entry.lines:
            if line.account.code in (SALE_OF_GOODS, COST_OF_GOODS_SOLD):
                made += line.credit_cents - line.debit_cents
    return Profit(made, left_out)
