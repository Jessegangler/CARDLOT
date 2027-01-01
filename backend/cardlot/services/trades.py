"""Our cards that went out in a trade. A trade makes no sale record, so they are read from its entry: what a card
counted for without the sales tax is on 4000, and its cost is on 5000. An undone trade is left out, a draft counts."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, aliased, joinedload

from ..models import Account, Card, Channel, EntrySource, JournalEntry, JournalLine
from .accounts import COST_OF_GOODS_SOLD, SALE_OF_GOODS


@dataclass(frozen=True)
class TradedOut:
    card: Card
    trade_date: date
    price_cents: int  # what it counted for, without the sales tax
    cost_cents: int
    undone_by_id: int | None = None  # the entry that took the trade back


def traded_out(session: Session, *, card_id: int | None = None, as_of: date | None = None) -> list[TradedOut]:
    """Every card we traded away, oldest trade first. A group that gave two cards to one trade is in it twice.
    ``as_of``: as it stood on that day, so a trade that was taken back later still counts."""
    taken_back = aliased(JournalEntry)
    stands = JournalEntry.reversed_by_entry_id.is_(None)
    if as_of is not None:
        stands = or_(stands, taken_back.entry_date > as_of)
    lines = (
        select(JournalLine)
        .join(JournalEntry)
        .join(Account, Account.id == JournalLine.account_id)
        .outerjoin(taken_back, taken_back.id == JournalEntry.reversed_by_entry_id)
        .where(
            JournalEntry.source == EntrySource.PURCHASE,
            JournalEntry.channel == Channel.TRADE,
            stands,
            JournalLine.card_id.is_not(None),
            Account.books_as.in_((SALE_OF_GOODS, COST_OF_GOODS_SOLD)),
        )
        .options(joinedload(JournalLine.entry), joinedload(JournalLine.account), joinedload(JournalLine.card))
        .order_by(JournalEntry.entry_date, JournalLine.id)
    )
    if card_id is not None:
        lines = lines.where(JournalLine.card_id == card_id)
    prices: dict[tuple[int, int], list[JournalLine]] = defaultdict(list)
    costs: dict[tuple[int, int], list[int]] = defaultdict(list)
    for line in session.scalars(lines):
        key = (line.entry_id, line.card_id)
        if line.account.books_as == SALE_OF_GOODS:
            prices[key].append(line)
        else:
            costs[key].append(line.debit_cents)
    out = []
    for key, sold in prices.items():
        # A card that cost nothing has no line on 5000.
        paid = costs[key] + [0] * (len(sold) - len(costs[key]))
        out += [
            TradedOut(line.card, line.entry.entry_date, line.credit_cents, cost, line.entry.reversed_by_entry_id)
            for line, cost in zip(sold, paid, strict=True)
        ]
    return out
