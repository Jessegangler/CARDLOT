"""What was in stock at the end of a day, at cost: for closing a month later, and for the accountant's package (#371).

A card only knows where it is today. The entries on 1290 Card Inventory know the day each card came in, left, came back
or got more expensive, so the stock of a past day is today's stock with every later entry taken off again. A draft
counts like a posted entry here, because the card has already moved.

Some changes have no entry that names the card, so they have a date of their own: a card made from the low-value pile, a
card from the inventory sheet, and a card sold in a Whatnot stream whose payout is not in yet.

Opening a sealed box has no entry either. The purchase names only the box, at its full cost, so on a day before that
purchase the box takes back the cost that its cards got, and the cards are left out.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from ..models import (
    Card,
    CardStatus,
    EntrySource,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValuePile,
    SealedOpening,
    SealedOpeningCard,
    ShowResult,
    WhatnotShow,
    WhatnotShowCard,
)
from . import accounts as acct
from .cards import sold_in_app
from .low_value_cards import UNSOLD_STATUSES, Pool

# Undoing one of these takes the cards it brought in out of CARDLOT again (entry_undo.py).
CARD_BUYING_SOURCES = (EntrySource.PURCHASE, EntrySource.PARTNER)


@dataclass(frozen=True)
class CardInStock:
    """``serial`` is empty for a card that was taken out of CARDLOT later, when its purchase was undone."""

    serial: str
    description: str
    purchase_date: date | None
    cost_cents: int


@dataclass(frozen=True)
class Stock:
    cards: list[CardInStock]
    pile: Pool

    @property
    def cost_cents(self) -> int:
        return sum(card.cost_cents for card in self.cards) + self.pile.cost_cents


def stock_on(session: Session, day: date) -> Stock:
    """Our own stock at the end of ``day``. Someone else's cards are left out."""
    booked_later = _booked_after(session, day)
    made_later = _made_from_pile_after(session, day)
    came_in_by_entry = _came_in_by_entry(session)
    sold_later = _sold_without_entry_after(session, day)
    opened_cost, box_of, box_bought = _opened_boxes(session)
    cards = []
    # Only the columns it needs: loading whole cards takes seconds with a big inventory.
    ours = (
        select(Card.id, Card.serial, Card.description, Card.purchase_date, Card.cost_cents, Card.status)
        .where(~Card.is_someone_elses)
        .order_by(Card.serial)
    )
    for card in session.execute(ours):
        box_id = box_of.get(card.id)
        if card.id in made_later or box_id in made_later:
            continue
        purchase_date = card.purchase_date if box_id is None else box_bought[box_id]
        bought_later = purchase_date is not None and purchase_date > day
        if bought_later and (box_id is not None or card.id not in came_in_by_entry):
            continue
        in_stock = card.status in UNSOLD_STATUSES or card.id in sold_later
        cost_cents = (card.cost_cents if in_stock else 0) - booked_later[card.id]
        if bought_later:
            cost_cents += opened_cost[card.id]
        # A card that cost nothing has no entry to go by: it is listed while it is in stock.
        if cost_cents or (in_stock and not card.cost_cents and not bought_later):
            cards.append(CardInStock(card.serial, card.description, card.purchase_date, cost_cents))
    return Stock(cards + _taken_out_after(session, day), _pile_on(session, day))


def _booked_after(session: Session, day: date) -> defaultdict[int, int]:
    """Per card, what entries dated after ``day`` put on 1290 for it, less what they took off."""
    totals = session.execute(
        select(JournalLine.card_id, func.sum(JournalLine.debit_cents - JournalLine.credit_cents))
        .join(JournalEntry)
        .where(
            JournalLine.account_id == acct.account_id(session, acct.CARD_INVENTORY),
            JournalLine.card_id.is_not(None),
            JournalEntry.entry_date > day,
        )
        .group_by(JournalLine.card_id)
    )
    return defaultdict(int, {card_id: int(cents) for card_id, cents in totals})


def _made_from_pile_after(session: Session, day: date) -> set[int]:
    """Binders and cards logged from the low-value pile after ``day``: until then their cost was the pile's."""
    made = select(LowValueMove.card_id).where(LowValueMove.card_id.is_not(None), LowValueMove.move_date > day)
    return set(session.scalars(made))


def _opened_boxes(session: Session) -> tuple[defaultdict[int, int], dict[int, int], dict[int, date | None]]:
    """What each box gave to the cards that came out of it, the box of every card that came out, and the day each box
    was bought. For a card from a box that came out of a case, that is the case."""
    given: defaultdict[int, int] = defaultdict(int)
    for box_id, cents in session.execute(select(SealedOpening.card_id, SealedOpening.cost_cents)):
        given[box_id] += cents
    came_out = select(SealedOpeningCard.card_id, SealedOpening.card_id).join(
        SealedOpening, SealedOpening.id == SealedOpeningCard.opening_id
    )
    out_of = {card_id: box_id for card_id, box_id in session.execute(came_out)}
    box_of = {}
    for card_id, box_id in out_of.items():
        # A box is always older than what came out of it, so this ends, also on rows that make no sense.
        while out_of.get(box_id, box_id) < box_id:
            box_id = out_of[box_id]
        box_of[card_id] = box_id
    boxes = select(Card.id, Card.purchase_date).where(Card.id.in_(select(SealedOpening.card_id)))
    return given, box_of, {box_id: bought for box_id, bought in session.execute(boxes)}


def _came_in_by_entry(session: Session) -> set[int]:
    """Cards whose purchase is an entry that names them. Its date is the one that counts."""
    bought = select(JournalLine.card_id).where(
        JournalLine.account_id == acct.account_id(session, acct.CARD_INVENTORY),
        JournalLine.card_id.is_not(None),
        JournalLine.debit_cents > 0,
        JournalLine.is_grading.is_not(True),
    )
    return set(session.scalars(bought))


def _sold_without_entry_after(session: Session, day: date) -> set[int]:
    """Cards that left after ``day`` with no entry for it: sold in the inventory sheet, or in a Whatnot stream whose
    payout is not in the books yet."""
    in_sheet = select(Card.id).where(Card.sheet_sold_date > day, Card.status.not_in(UNSOLD_STATUSES))
    in_stream = (
        select(WhatnotShowCard.card_id)
        .join(WhatnotShow)
        .join(Card, Card.id == WhatnotShowCard.card_id)
        .where(
            WhatnotShow.show_date > day,
            WhatnotShowCard.result == ShowResult.SOLD,
            Card.status == CardStatus.SOLD,
        )
    )
    return set(session.scalars(in_sheet.union(in_stream))) - set(session.scalars(sold_in_app()))


def _taken_out_after(session: Session, day: date) -> list[CardInStock]:
    """Cards bought by ``day`` whose purchase was undone after it. The card is gone, and its lines on both entries lost
    their link to it, but on ``day`` it was in stock."""
    undone = aliased(JournalEntry)
    pile_entries = select(LowValueMove.entry_id).where(LowValueMove.entry_id.is_not(None))
    lines = session.execute(
        select(JournalLine.description, undone.entry_date, JournalLine.credit_cents)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .join(undone, undone.id == JournalEntry.reverses_entry_id)
        .where(
            JournalLine.account_id == acct.account_id(session, acct.CARD_INVENTORY),
            JournalLine.card_id.is_(None),
            JournalLine.credit_cents > 0,
            JournalEntry.entry_date > day,
            undone.entry_date <= day,
            undone.source.in_(CARD_BUYING_SOURCES),
            undone.id.not_in(pile_entries),
        )
        .order_by(JournalLine.id)
    )
    return [CardInStock("", description, bought, cents) for description, bought, cents in lines]


def _pile_on(session: Session, day: date) -> Pool:
    """Our low-value cards. A move that was undone after ``day`` still stood on it."""
    of_others = select(LowValuePile.id).where(LowValuePile.consignment_id.is_not(None))
    entry, reversal = aliased(JournalEntry), aliased(JournalEntry)
    cards, cost_cents = session.execute(
        select(func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents))
        .outerjoin(entry, entry.id == LowValueMove.entry_id)
        .outerjoin(reversal, reversal.id == entry.reversed_by_entry_id)
        .where(or_(LowValueMove.pile_id.is_(None), LowValueMove.pile_id.not_in(of_others)))
        .where(LowValueMove.move_date <= day, or_(reversal.id.is_(None), reversal.entry_date > day))
    ).one()
    return Pool(cards or 0, cost_cents or 0)
