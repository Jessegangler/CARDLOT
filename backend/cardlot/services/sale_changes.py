"""When a sale was refunded, returned, cancelled or undone, and how it stood on an earlier day (#372).

A sale only remembers what was given back in total. The entries behind it know when: "Refund sale 5", "Cancel sale 5"
and "Return CL-000012, sale 5" (services/problems.py), or the reversal of the sale's own entry. A return that brought
nothing back books no entry, so its day comes from the audit log. eBay and Whatnot give money back in a payout, so that
counts from the payout's day, as in the books, and from the day of the return while no payout has it. Anything no entry
explains counts from the day of the sale.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import Select, or_, select
from sqlalchemy.orm import Session, aliased

from .. import us_time
from ..models import (
    AuditLog,
    EntrySource,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValueMoveKind,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
    as_utc,
)
from . import accounts as acct
from . import business, consigned_sales
from .order_refunds import OrderRefund, pile_price, posted_refunds, split_up_to
from .problems import pile_cost
from .selling_places import is_own_sale

NAMES_A_SALE = re.compile(r"^(?:Refund |Cancel |.*, )sale (\d+)$")
# Where the price of a refunded card comes out of: our sales, or for someone else's card its owner and our fee.
PRICE_ACCOUNTS = {acct.SALE_OF_GOODS, acct.OWED_TO_CONSIGNORS, acct.CONSIGNMENT_FEES_EARNED}
CLOSED_WITHOUT_ENTRY = "Did not come back"
BACK_WITHOUT_ENTRY = "Came back"
NOT_EXPLAINED = "No entry"


@dataclass(frozen=True)
class SaleChange:
    """One thing given back. ``item`` is empty when it is only the shipping."""

    day: date
    what: str
    sale: Sale
    item: SaleItem | SalePileItem | None
    refunded_cents: int = 0
    shipping_cents: int = 0
    cards_back: int = 0
    cost_back_cents: int = 0
    only_money: bool = False  # a payout's refund: it says nothing about the card


class SalesOnDay:
    """The sales as they stood at the end of ``day``."""

    def __init__(self, changes: Sequence[SaleChange], day: date) -> None:
        self._later: dict[SaleItem | SalePileItem, list[SaleChange]] = defaultdict(list)
        for change in changes:
            if change.day > day and change.item is not None:
                self._later[change.item].append(change)

    def refunded_cents(self, item: SaleItem | SalePileItem) -> int:
        return item.refunded_cents - sum(change.refunded_cents for change in self._later.get(item, []))

    def cards_returned(self, item: SalePileItem) -> int:
        return item.returned - sum(change.cards_back for change in self._later.get(item, []))

    def outcome(self, item: SaleItem) -> SaleItemOutcome:
        """Nothing but a payout's refund can happen to a card's sale once it is closed. So if anything else happened
        later, it was still open."""
        was_open = any(not change.only_money for change in self._later.get(item, []))
        return SaleItemOutcome.SOLD if was_open else item.outcome


def sale_changes(session: Session) -> list[SaleChange]:
    """Everything that was ever given back, oldest first."""
    entries = _entries_by_sale(session)
    undone = _undone_sales(session)
    closed = _closed_without_entry(session)
    in_payouts = posted_refunds(session)
    changes = []
    for sale in session.scalars(_touched_sales()):
        refunds = in_payouts.get((sale.channel, sale.order_number), [])
        if refunds and consigned_sales.is_in_order(session, sale.order_number):
            refunds = []  # waits in 9000, and comes out of the price with the return
        changes += _changes_of(session, sale, entries[sale.id], undone.get(sale.id), closed, refunds)
    return sorted(changes, key=lambda change: change.day)


def _touched_sales() -> Select[tuple[Sale]]:
    """The sales something was given back on, oldest first. The database picks them: most sales have nothing."""
    items = select(SaleItem.sale_id).where(or_(SaleItem.outcome != SaleItemOutcome.SOLD, SaleItem.refunded_cents != 0))
    pile_items = select(SalePileItem.sale_id).where(or_(SalePileItem.refunded_cents != 0, SalePileItem.returned != 0))
    return (
        select(Sale)
        .where(or_(Sale.shipping_refunded_cents != 0, Sale.id.in_(items), Sale.id.in_(pile_items)))
        .order_by(Sale.id)
    )


def _entries_by_sale(session: Session) -> defaultdict[int, list[JournalEntry]]:
    entries = defaultdict(list)
    refunds = select(JournalEntry).where(JournalEntry.source == EntrySource.REFUND)
    for entry in session.scalars(refunds.order_by(JournalEntry.entry_date, JournalEntry.id)):
        named = NAMES_A_SALE.match(entry.reference)
        if named:
            entries[int(named[1])].append(entry)
    return entries


def _undone_sales(session: Session) -> dict[int, JournalEntry]:
    """Sales whose own entry was reversed, with the reversal."""
    booked, reversal = aliased(JournalEntry), aliased(JournalEntry)
    rows = session.execute(
        select(Sale.id, reversal)
        .join(booked, booked.id == Sale.entry_id)
        .join(reversal, reversal.id == booked.reversed_by_entry_id)
    )
    return {sale_id: entry for sale_id, entry in rows}


def _closed_without_entry(session: Session) -> dict[tuple[int, int], date]:
    """(sale, card) of the returns that booked nothing: never came back, with the day it was marked, or came back and
    cost nothing, with the day someone typed."""
    days = {}
    clock = business.clock(session)
    for logged in session.scalars(select(AuditLog).where(AuditLog.action.in_(("card.lost", "card.returned")))):
        named = NAMES_A_SALE.match(logged.detail)
        if named and logged.action == "card.returned":
            days[int(named[1]), int(logged.object_id)] = date.fromisoformat(logged.detail.split(",")[0])
        elif named:
            marked = us_time.local(clock, as_utc(logged.at))  # the day on the business's own clock
            days[int(named[1]), int(logged.object_id)] = marked.date()
    return days


def _changes_of(
    session: Session,
    sale: Sale,
    entries: Sequence[JournalEntry],
    reversal: JournalEntry | None,
    closed: dict[tuple[int, int], date],
    in_payouts: Sequence[OrderRefund],
) -> Iterator[SaleChange]:
    """The sale's changes. What is left unexplained at the end gets the day of the sale."""
    price_left = {item: item.refunded_cents for item in [*sale.items, *sale.pile_items]}
    cards_left = {item: item.returned for item in sale.pile_items}
    shipping_left = sale.shipping_refunded_cents
    explained, booked_back = set(), set()
    for item, move in _back_without_entry(session, sale):
        cards_left[item] -= move.cards
        yield SaleChange(move.move_date, BACK_WITHOUT_ENTRY, sale, item, cards_back=move.cards)
    items = [*price_left]
    for refund in in_payouts:
        shares = split_up_to(refund.price_cents, [price_left[item] for item in items])
        for item, share in zip(items, shares, strict=True):
            if share:
                price_left[item] -= share
                yield SaleChange(refund.day, refund.reference, sale, item, share, only_money=True)
    for entry in entries:
        shipping = min(shipping_left, _debits(entry.lines, {acct.EBAY_SHIPPING_INCOME}))
        if shipping:
            shipping_left -= shipping
            yield SaleChange(entry.entry_date, entry.reference, sale, None, shipping_cents=shipping)
        for card_id in dict.fromkeys(item.card_id for item in sale.items):
            lines = [line for line in entry.lines if line.card_id == card_id]
            given_back, cost_back = _debits(lines, PRICE_ACCOUNTS), _debits(lines, {acct.CARD_INVENTORY})
            for item in (item for item in sale.items if item.card_id == card_id):
                all_given_back = not is_own_sale(sale.channel) and bool(lines)
                refunded = price_left[item] if all_given_back else min(price_left[item], given_back)
                cost = min(cost_back, item.cost_cents) if item.outcome != SaleItemOutcome.SOLD else 0
                if not refunded and not cost:
                    continue
                price_left[item] -= refunded
                given_back -= min(given_back, refunded)
                cost_back -= cost
                explained.add(item)
                back = 1 if cost else 0
                if back:
                    booked_back.add(item)
                yield SaleChange(entry.entry_date, entry.reference, sale, item, refunded, 0, back, cost)
        for change in _pile_changes(session, sale, entry, price_left, cards_left):
            explained.add(change.item)
            yield change
    for item in sale.items:
        day = closed.get((sale.id, item.card_id))
        is_back = item.outcome == SaleItemOutcome.RETURNED and item not in booked_back
        if day is not None and (is_back or item.outcome == SaleItemOutcome.LOST_OR_REFUNDED):
            explained.add(item)
            what = BACK_WITHOUT_ENTRY if is_back else CLOSED_WITHOUT_ENTRY
            yield SaleChange(day, what, sale, item, price_left[item], cards_back=int(is_back))
            price_left[item] = 0
    day, what = (reversal.entry_date, reversal.reference) if reversal else (sale.sale_date, NOT_EXPLAINED)
    for item in sale.items:
        if price_left[item] or (item.outcome != SaleItemOutcome.SOLD and item not in explained):
            cost = item.cost_cents if reversal else 0
            yield SaleChange(day, what, sale, item, price_left[item], 0, 1 if reversal else 0, cost)
    for item in sale.pile_items:
        if price_left[item] or cards_left[item]:
            cost = item.cost_cents if reversal else 0
            yield SaleChange(day, what, sale, item, price_left[item], 0, cards_left[item], cost)
    if shipping_left:
        yield SaleChange(day, what, sale, None, shipping_cents=shipping_left)


def _back_without_entry(session: Session, sale: Sale) -> Iterator[tuple[SalePileItem, LowValueMove]]:
    """Low-value cards that came back after their money was given back, which books nothing."""
    for item in sale.pile_items:
        for move in session.scalars(select(LowValueMove).where(LowValueMove.sale_pile_item_id == item.id)):
            yield item, move


def _pile_changes(
    session: Session,
    sale: Sale,
    entry: JournalEntry,
    price_left: dict[SaleItem | SalePileItem, int],
    cards_left: dict[SalePileItem, int],
) -> Iterator[SaleChange]:
    """Low-value cards sold by count: their lines name no card, only the words on them. Two of a sale can have the same
    words, so each line and each move is counted once."""
    refunded = _pile_money_back(sale, entry, price_left)
    cards, cost = _pile_cards_back(session, sale, entry, cards_left, refunded)
    for item in sale.pile_items:
        if not is_own_sale(sale.channel) and cards[item]:  # the money itself went back in a payout
            back_before = item.returned - cards_left[item] - cards[item]
            refunded[item] = min(price_left[item], pile_price(item, back_before, back_before + cards[item]))
            price_left[item] -= refunded[item]
        if refunded[item] or cards[item]:
            yield SaleChange(entry.entry_date, entry.reference, sale, item, refunded[item], 0, cards[item], cost[item])


def _pile_money_back(
    sale: Sale, entry: JournalEntry, price_left: dict[SaleItem | SalePileItem, int]
) -> dict[SalePileItem, int]:
    """What this entry gave back on each pile item, taken off ``price_left``."""
    refunded = dict.fromkeys(sale.pile_items, 0)
    for line in entry.lines:
        if line.card_id is not None or line.account.books_as not in PRICE_ACCOUNTS:
            continue
        cents = line.debit_cents
        alike = [item for item in sale.pile_items if f"{item.count:,} x {item.description}" == line.description]
        for item in sorted(alike, key=lambda item: price_left[item] != cents):
            taken = min(price_left[item], cents)
            price_left[item] -= taken
            refunded[item] += taken
            cents -= taken
    return refunded


def _pile_cards_back(
    session: Session,
    sale: Sale,
    entry: JournalEntry,
    cards_left: dict[SalePileItem, int],
    refunded: dict[SalePileItem, int],
) -> tuple[dict[SalePileItem, int], dict[SalePileItem, int]]:
    """The cards this entry put back in the pile and their cost, per pile item, taken off ``cards_left``."""
    cards, cost = dict.fromkeys(sale.pile_items, 0), dict.fromkeys(sale.pile_items, 0)
    moves = select(LowValueMove).where(
        LowValueMove.entry_id == entry.id, LowValueMove.kind == LowValueMoveKind.RETURNED
    )
    for move in session.scalars(moves.order_by(LowValueMove.id)):
        number, cents = move.cards, move.cost_cents
        alike = [item for item in sale.pile_items if item.description.strip() == move.note]
        # Best: it has room for them all, got money back in this entry, and they cost what its cards cost.
        alike.sort(
            key=lambda item: (
                cards_left[item] < move.cards,
                not refunded[item],
                pile_cost(item, item.returned - cards_left[item], item.returned - cards_left[item] + move.cards)
                != move.cost_cents,
            )
        )
        for item in alike:
            taken = min(cards_left[item], number)
            if not taken:
                continue
            share = cents * taken // number
            cards_left[item] -= taken
            cards[item] += taken
            cost[item] += share
            number, cents = number - taken, cents - share
    return cards, cost


def _debits(lines: Sequence[JournalLine], codes: set[str]) -> int:
    return sum(line.debit_cents for line in lines if line.account.books_as in codes)
