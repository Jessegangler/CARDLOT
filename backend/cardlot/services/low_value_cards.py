"""The low-value cards: thousands of cards not worth a row each, kept as one count and one total cost.

The pool is never a ``Card``, so it cannot distort sell-through, days to sell or the other per-card figures. Its cost
is part of 1290 like any other stock. Cards leave it by count, each at the pool's average cost:
* a binder becomes one ordinary card, sold like any other (a direct sale, a card show, Whatnot, eBay). Its cost only
  moves within 1290, so nothing is booked until it sells;
* a giveaway moves its cost from 1290 to 6000 Advertising. That cost never reaches 5000, or it would be deducted twice;
* a sale at a card show moves its cost from 1290 to 5000, in the entry of that sale (services/card_shows.py).

The pool is the sum of its moves, so every change stays on record. A move goes with its entry: once the entry is
deleted or reversed, the cards are back where they were.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import Select, delete, func, or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import (
    Card,
    CardPhoto,
    CardStatus,
    Channel,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValueMoveKind,
    User,
    WhatnotShowCard,
)
from . import accounts as acct
from . import ledger, reports
from .booking import book
from .cards import create_card, sold_in_app
from .ledger import LineInput, require_writer
from .purchases import Payment

BINDER_LOT = "Low-value binders"
POOL_DESCRIPTION = "Low-value cards"
UNSOLD_STATUSES = (CardStatus.HOLD, CardStatus.LISTED, CardStatus.AT_GRADER, CardStatus.WITH_SELLER)


@dataclass(frozen=True)
class Pool:
    cards: int
    cost_cents: int

    def cost_of(self, cards: int) -> int:
        """What this many cards cost at the pool's average, rounded down. The last cards out take the whole rest,
        so the pool always ends at exactly zero."""
        return self.cost_cents if cards == self.cards else self.cost_cents * cards // self.cards


@dataclass(frozen=True)
class BooksComparison:
    """1290 against the cost of the cards in the app. ``difference_cents`` above zero is cost in the books that no card
    accounts for."""

    inventory_account_cents: int
    cards_cost_cents: int
    pool_cost_cents: int

    @property
    def difference_cents(self) -> int:
        return self.inventory_account_cents - self.cards_cost_cents - self.pool_cost_cents


def moves(session: Session) -> list[LowValueMove]:
    """Every move that still stands, newest first."""
    order = (LowValueMove.move_date.desc(), LowValueMove.id.desc())
    return list(session.scalars(_standing(select(LowValueMove)).order_by(*order)))


def pool(session: Session, as_of: date | None = None) -> Pool:
    """What is in the pool now, or at the end of ``as_of``."""
    query = _standing(select(func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents)))
    if as_of is not None:
        query = query.where(LowValueMove.move_date <= as_of)
    cards, cost_cents = session.execute(query).one()
    return Pool(cards or 0, cost_cents or 0)


def given_away(session: Session, date_from: date, date_to: date) -> Pool:
    """The cards given away between the dates (both included), and what they cost."""
    cards, cost_cents = session.execute(
        _standing(select(func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents))).where(
            LowValueMove.kind == LowValueMoveKind.GIVEAWAY, LowValueMove.move_date.between(date_from, date_to)
        )
    ).one()
    return Pool(-(cards or 0), -(cost_cents or 0))


def unsold_cost_cents(session: Session) -> int:
    """The cost of everything in stock, the pool included: what 1290 should be."""
    return _unsold_cards_cost(session) + pool(session).cost_cents


def compare_with_books(session: Session, today: date) -> BooksComparison:
    """The inventory does not need the books: while the chart has no 1290, the books hold nothing."""
    inventory_id = acct.find_account_id(session, acct.CARD_INVENTORY)
    booked = reports.net_by_account(session, None, today)
    return BooksComparison(
        inventory_account_cents=0 if inventory_id is None else booked.get(inventory_id, 0),
        cards_cost_cents=_unsold_cards_cost(session),
        pool_cost_cents=pool(session).cost_cents,
    )


def add_cards(
    session: Session,
    user: User | None,
    *,
    move_date: date,
    cards: int,
    cost_cents: int,
    note: str = "",
    payment: Payment | None = None,
    reference: str = "",
    post_now: bool = False,
) -> LowValueMove:
    """Put cards in the pool. ``payment`` is how a new purchase was paid, which books it. None means the cost is
    already in 1290 (the Xero history), so booking it again would count it twice."""
    require_writer(user, "add low-value cards")
    if cards < 1:
        raise BookkeepingError("Say how many cards there are.")
    if cost_cents < 0:
        raise BookkeepingError("The total cost cannot be negative.")
    entry = None
    if payment is None:
        ledger.require_open_period(session, move_date)
    else:
        if cost_cents == 0:
            raise BookkeepingError("Enter what the cards cost.")
        entry = _book_cost(
            session,
            user,
            move_date,
            reference or f"{POOL_DESCRIPTION}: {cards:,} bought",
            debit=acct.account_id(session, acct.CARD_INVENTORY),
            credit=acct.payment_account_id(session, payment.method, payment.partner, payment.personal_choice),
            cost_cents=cost_cents,
            source=EntrySource.PURCHASE,
            post_now=post_now,
        )
    return _record(session, user, LowValueMoveKind.ADDED, move_date, cards, cost_cents, note, entry=entry)


def make_binder(session: Session, user: User | None, *, move_date: date, cards: int, description: str) -> LowValueMove:
    """Take cards out to sell together, as one card in the inventory with their share of the cost."""
    require_writer(user, "make binders")
    if not description.strip():
        raise BookkeepingError("Give the binder a name.")
    ledger.require_open_period(session, move_date)
    cost_cents = _cost_to_take(session, cards)
    binder = create_card(session, description.strip(), cost_cents, purchase_date=move_date)
    binder.lot = BINDER_LOT
    return _record(session, user, LowValueMoveKind.BINDER, move_date, -cards, -cost_cents, card=binder)


def give_away(
    session: Session,
    user: User | None,
    *,
    move_date: date,
    cards: int,
    note: str = "",
    show_id: int | None = None,
    post_now: bool = False,
) -> LowValueMove:
    """Cards given to viewers or buyers as marketing: debit 6000 Advertising, credit 1290 with their cost."""
    require_writer(user, "record giveaways")
    cost_cents = _cost_to_take(session, cards)
    entry = None
    if cost_cents:
        entry = _book_cost(
            session,
            user,
            move_date,
            f"Giveaway: {cards:,} low-value cards" + (f", {note}" if note else ""),
            debit=acct.account_id(session, acct.ADVERTISING),
            credit=acct.account_id(session, acct.CARD_INVENTORY),
            cost_cents=cost_cents,
            source=EntrySource.EXPENSE,
            channel=Channel.WHATNOT if show_id else Channel.NONE,
            post_now=post_now,
        )
    else:
        ledger.require_open_period(session, move_date)
    return _record(
        session, user, LowValueMoveKind.GIVEAWAY, move_date, -cards, -cost_cents, note, entry=entry, show_id=show_id
    )


def sold_at_show(
    session: Session, user: User | None, *, entry: JournalEntry, cards: int, cost_cents: int, note: str = ""
) -> LowValueMove:
    """Cards sold straight from the pile. ``entry`` is the sale's, which books their cost, so they come back with it."""
    kind = LowValueMoveKind.SOLD
    return _record(session, user, kind, entry.entry_date, -cards, -cost_cents, note, entry=entry)


def undo(session: Session, user: User | None, move_id: int, today: date) -> None:
    """Take a move back: a draft entry is deleted, a posted one is reversed today, and a binder is taken apart."""
    require_writer(user, "undo low-value card changes")
    move = next((each for each in moves(session) if each.id == move_id), None)
    if move is None:
        raise NotFound("That change does not exist, or it is already undone.")
    if move.kind == LowValueMoveKind.SOLD:
        raise BookkeepingError("These cards are part of a sale at a card show. Undo that sale in Events.")
    left = pool(session)
    _require_possible(Pool(left.cards - move.cards, left.cost_cents - move.cost_cents))
    detail = f"{move.kind.value}, {move.cards} cards, {move.cost_cents} cents"
    if move.entry_id is not None:
        entry = session.get(JournalEntry, move.entry_id)
        if entry.status == EntryStatus.DRAFT:
            ledger.delete_draft(session, user, entry)  # the move goes with it
        else:
            ledger.reverse_entry(session, user, entry, today)
    else:
        ledger.require_open_period(session, move.move_date)
        if move.card_id is not None:
            _delete_binder(session, move.card_id)  # the move goes with it
        else:
            session.delete(move)
            session.flush()
    audit.log(session, user, "low_value.undo", "low_value_move", move_id, detail)


def require_possible_pool(session: Session) -> None:
    """Call after taking out cards that were added: others may have left the pile since."""
    _require_possible(pool(session))


def _require_possible(left: Pool) -> None:
    if left.cards < 0 or left.cost_cents < 0 or (left.cards == 0 and left.cost_cents):
        raise BookkeepingError("Some of these cards already went into binders, giveaways or sales. Undo those first.")


def _standing(query: Select) -> Select:
    """Leaves out the moves whose entry was reversed."""
    return query.outerjoin(JournalEntry, JournalEntry.id == LowValueMove.entry_id).where(
        or_(LowValueMove.entry_id.is_(None), JournalEntry.reversed_by_entry_id.is_(None))
    )


def _unsold_cards_cost(session: Session) -> int:
    cost = select(func.coalesce(func.sum(Card.cost_cents), 0)).where(Card.status.in_(UNSOLD_STATUSES))
    return int(session.scalar(cost))


def _cost_to_take(session: Session, cards: int) -> int:
    left = pool(session)
    if cards < 1:
        raise BookkeepingError("Say how many cards to take out.")
    if cards > left.cards:
        raise BookkeepingError(f"Only {left.cards:,} low-value cards are left.")
    return left.cost_of(cards)


def _book_cost(
    session: Session,
    user: User | None,
    entry_date: date,
    reference: str,
    *,
    debit: int,
    credit: int,
    cost_cents: int,
    source: EntrySource,
    channel: Channel = Channel.NONE,
    post_now: bool,
) -> JournalEntry:
    lines = [
        LineInput(debit, debit_cents=cost_cents, description=POOL_DESCRIPTION),
        LineInput(credit, credit_cents=cost_cents, description=POOL_DESCRIPTION),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=source,
        lines=lines,
        channel=channel,
        post_now=post_now,
    )


def _record(
    session: Session,
    user: User | None,
    kind: LowValueMoveKind,
    move_date: date,
    cards: int,
    cost_cents: int,
    note: str = "",
    *,
    entry: JournalEntry | None = None,
    card: Card | None = None,
    show_id: int | None = None,
) -> LowValueMove:
    move = LowValueMove(
        kind=kind,
        move_date=move_date,
        cards=cards,
        cost_cents=cost_cents,
        note=note.strip(),
        entry_id=entry.id if entry else None,
        card_id=card.id if card else None,
        show_id=show_id,
    )
    session.add(move)
    session.flush()
    audit.log(session, user, f"low_value.{kind.value}", "low_value_move", move.id, f"{cards} cards, {cost_cents} cents")
    return move


def _delete_binder(session: Session, card_id: int) -> None:
    """Only a binder nothing else refers to: once it was sold, shown or booked, its history needs the card."""
    binder = session.get(Card, card_id)
    in_use = (
        binder.status != CardStatus.HOLD
        or session.scalar(select(WhatnotShowCard.id).where(WhatnotShowCard.card_id == card_id).limit(1))
        or session.scalar(select(JournalLine.id).where(JournalLine.card_id == card_id).limit(1))
        or session.scalar(select(Card.id).where(Card.id == card_id, Card.id.in_(sold_in_app())))
    )
    if in_use:
        raise BookkeepingError(f"{binder.serial} is listed, sold or in a Whatnot show, so it cannot be taken apart.")
    session.execute(delete(CardPhoto).where(CardPhoto.card_id == card_id))
    session.delete(binder)
    session.flush()
