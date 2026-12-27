"""The low-value cards: thousands of cards not worth a row each, kept as one count and one total cost.

The pool is never a ``Card``, so it cannot distort sell-through, days to sell or the other per-card figures. Its cost
is part of 1290 like any other stock. Cards leave it by count, each at the pool's average cost:
* a binder becomes one ordinary card, sold like any other (a direct sale, a card show, Whatnot, eBay). Its cost only
  moves within 1290, so nothing is booked until it sells;
* one card worth logging becomes a card of its own (``pull_out``), at a cost that is chosen. Nothing is booked either;
* a giveaway moves its cost from 1290 to 6000 Advertising. That cost never reaches 5000, or it would be deducted twice;
* a sale by count moves its cost from 1290 to 5000, in the entry of that sale (at an event in services/card_shows.py,
  elsewhere in services/pile_sales.py). A refund can bring cards back, at the cost they left with.

* cards that are lost, damaged or thrown away move their cost to 5000 too. After a recount the count can also change by
  itself, when the old number was only a guess: then the cost stays.

The pool is the sum of its moves, so every change stays on record. A move goes with its entry: once the entry is
deleted or reversed, the cards are back where they were.

The pool can be in several piles (services/named_piles.py), each with its own count, cost and average. Without a
``pile_id`` every function here is about the cards in no named pile.

Part of the pool can be marked as from a lot, which lets the lot cost what was paid for it (services/lot_shares.py).
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, Figures, NotFound, PermissionDenied
from ..models import (
    Card,
    CardPhoto,
    CardShowBuy,
    CardStatus,
    Channel,
    ConsignmentCard,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValueMoveKind,
    LowValuePile,
    User,
    WhatnotShowCard,
)
from ..money import dollars
from ..permissions import Permission, may, require
from . import accounts as acct
from . import consigned_sales, ledger, lot_shares, reports
from .booking import book
from .card_names import use_one_spelling
from .cards import create_card, sold_in_app
from .ledger import LineInput
from .lot_shares import standing
from .lots import lot_date
from .named_piles import check_own_pile, check_pile
from .purchases import NewCard, Payment, create_new_card
from .replace_entry import replace_entry, take_back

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
    return list(session.scalars(standing(select(LowValueMove)).order_by(*order)))


def pool(session: Session, as_of: date | None = None, *, pile_id: int | None = None) -> Pool:
    """What is in one pile now, or at the end of ``as_of``."""
    query = standing(select(func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents)))
    query = query.where(LowValueMove.pile_id == pile_id)
    if as_of is not None:
        query = query.where(LowValueMove.move_date <= as_of)
    cards, cost_cents = session.execute(query).one()
    return Pool(cards or 0, cost_cents or 0)


def all_piles(session: Session) -> Pool:
    """Every low-value card of ours, whatever pile it is in."""
    left = [pile for pile_id, pile in each_pile(session).items() if pile_id not in _of_others(session)]
    return Pool(sum(pile.cards for pile in left), sum(pile.cost_cents for pile in left))


def each_pile(session: Session) -> dict[int | None, Pool]:
    sums = select(LowValueMove.pile_id, func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents))
    rows = session.execute(standing(sums).group_by(LowValueMove.pile_id))
    return {pile_id: Pool(cards, cost_cents) for pile_id, cards, cost_cents in rows}


def _of_others(session: Session) -> set[int]:
    return set(session.scalars(select(LowValuePile.id).where(LowValuePile.consignment_id.is_not(None))))


def given_away(session: Session, date_from: date, date_to: date) -> Pool:
    """The cards given away between the dates (both included), and what they cost."""
    cards, cost_cents = session.execute(
        standing(select(func.sum(LowValueMove.cards), func.sum(LowValueMove.cost_cents))).where(
            LowValueMove.kind == LowValueMoveKind.GIVEAWAY, LowValueMove.move_date.between(date_from, date_to)
        )
    ).one()
    return Pool(-(cards or 0), -(cost_cents or 0))


def unsold_cost_cents(session: Session) -> int:
    """The cost of everything in stock, the pool included: what 1290 should be."""
    return _unsold_cards_cost(session) + all_piles(session).cost_cents


def compare_with_books(session: Session, today: date) -> BooksComparison:
    """The inventory does not need the books: while the chart has no 1290, the books hold nothing."""
    inventory_id = acct.find_account_id(session, acct.CARD_INVENTORY)
    booked = reports.net_by_account(session, None, today)
    return BooksComparison(
        inventory_account_cents=0 if inventory_id is None else booked.get(inventory_id, 0),
        cards_cost_cents=_unsold_cards_cost(session),
        pool_cost_cents=all_piles(session).cost_cents,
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
    lot: str = "",
    pile_id: int | None = None,
) -> LowValueMove:
    """Put cards in the pool. ``payment`` is how a new purchase was paid, which books it. None means the cost is
    already in 1290 (the Xero history), so booking it again would count it twice. ``lot`` is the one all of them came
    from: their cost counts as part of it."""
    pile = check_pile(session, pile_id, lot)
    is_theirs = pile is not None and pile.consignment is not None
    needed = (Permission.EDIT_CARDS,) if is_theirs else (Permission.BUY, Permission.IMPORT_CARDS)
    require(user, "add low-value cards", *needed)
    _require_no_cost(pile, cost_cents, payment)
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
    return _record(
        session,
        user,
        LowValueMoveKind.ADDED,
        move_date,
        cards,
        cost_cents,
        note,
        entry=entry,
        lot=lot.strip(),
        pile_id=pile_id,
    )


def change_added(
    session: Session,
    user: User | None,
    move_id: int,
    *,
    move_date: date,
    cards: int,
    cost_cents: int,
    note: str = "",
    lot: str = "",
    keep_payment: bool = True,
    payment: Payment | None = None,
    post_now: bool = False,
) -> LowValueMove:
    """Correct cards that were added before: how many, what they cost, when, from which lot. ``keep_payment`` leaves how
    they were paid as it was, or not booked. Otherwise ``payment`` says it again, as in ``add_cards``."""
    require(user, "change low-value cards", Permission.BUY)
    move = next((each for each in moves(session) if each.id == move_id), None)
    if move is None or move.kind != LowValueMoveKind.ADDED:
        raise NotFound("Those cards were undone already, or were not added here.")
    pile = check_pile(session, move.pile_id, lot)
    _require_no_cost(pile, cost_cents, payment)
    entry = move.entry
    if entry is not None and session.scalar(select(CardShowBuy.id).where(CardShowBuy.entry_id == entry.id)):
        raise BookkeepingError("These cards were bought at an event. Change that buy in Events.")
    if cards < 1:
        raise BookkeepingError("Say how many cards there are.")
    if cost_cents < 0:
        raise BookkeepingError("The total cost cannot be negative.")
    if keep_payment:
        paid_from = None if entry is None else next(line.account_id for line in entry.lines if line.credit_cents)
    elif payment is not None:
        paid_from = acct.payment_account_id(session, payment.method, payment.partner, payment.personal_choice)
    else:
        paid_from = None
    before = f"{move.cards} cards, {move.cost_cents} cents"
    ledger.require_open_period(session, move.move_date)
    ledger.require_open_period(session, move_date)
    if paid_from is not None and not cost_cents:
        raise BookkeepingError("Enter what the cards cost.")
    if paid_from is None:
        move.entry = None  # before its draft is deleted, or the move would go with it
        session.flush()
        if entry is not None:
            take_back(session, user, entry)
    else:
        words = f"{POOL_DESCRIPTION}: {cards:,} bought"
        lines = _cost_lines(acct.account_id(session, acct.CARD_INVENTORY), paid_from, cost_cents)
        if entry is None:
            move.entry = book(
                session,
                user,
                entry_date=move_date,
                reference=words,
                source=EntrySource.PURCHASE,
                lines=lines,
                post_now=post_now,
            )
        else:
            move.entry = replace_entry(session, user, entry, entry_date=move_date, reference=words, lines=lines)
    move.move_date, move.cards, move.cost_cents = move_date, cards, cost_cents
    move.note, move.lot = note.strip(), lot.strip()
    session.flush()
    require_possible_pool(session)
    audit.log(
        session,
        user,
        "low_value.change",
        "low_value_move",
        move.id,
        f"{before}, now {cards} cards, {cost_cents} cents",
    )
    return move


def make_binder(
    session: Session,
    user: User | None,
    *,
    move_date: date,
    cards: int,
    description: str,
    lot: str = "",
    show_id: int | None = None,
    pile_id: int | None = None,
) -> LowValueMove:
    """Take cards out to sell together, as one card in the inventory with their share of the cost. With a ``lot``, the
    binder belongs to it, so what it sells for counts as money back. Leave it empty for cards from several lots.
    ``show_id`` is the Whatnot show they were sold on by count (services/whatnot_pile_sales.py)."""
    require(user, "make binders", Permission.EDIT_CARDS, Permission.SELL)
    if not description.strip():
        raise BookkeepingError("Give the binder a name.")
    check_own_pile(session, pile_id, lot)
    ledger.require_open_period(session, move_date)
    cost_cents = _cost_to_take(session, cards, pile_id)
    lot = lot.strip()
    if lot:
        lot_shares.check_can_take(session, lot, cards, cost_cents)
    bought_on = lot_date(session, lot).day if lot else move_date
    binder = create_card(session, description.strip(), cost_cents, purchase_date=bought_on)
    binder.lot = lot or BINDER_LOT
    use_one_spelling(session, user)
    return _record(
        session,
        user,
        LowValueMoveKind.BINDER,
        move_date,
        -cards,
        -cost_cents,
        card=binder,
        show_id=show_id,
        lot=lot,
        pile_id=pile_id,
    )


def pull_out(
    session: Session,
    user: User | None,
    card: NewCard,
    *,
    move_date: date,
    lot: str = "",
    bought_on: date | None = None,
    pile_id: int | None = None,
) -> LowValueMove:
    """Log one card from the pool on its own, at ``card.price_cents``, which comes out of the pool and out of what is
    left of ``lot``. Nothing is booked: the cost stays in 1290. ``bought_on`` is for a lot whose date nobody knows.
    Someone who may not see costs can't type one either: the card then takes the average of the pool."""
    require(user, "log cards", Permission.EDIT_CARDS)
    check_own_pile(session, pile_id, lot)
    sees_cost = may(user, Permission.SEE_COST)
    if card.price_cents and not sees_cost:
        raise PermissionDenied("You can't say what a card cost. Leave it empty, and it gets the pile's average.")
    ledger.require_open_period(session, move_date)
    if card.group_count != 1:
        raise BookkeepingError("Pull cards out one at a time.")
    if not card.description.strip():
        raise BookkeepingError("Give the card a title.")
    cost_cents, lot, left = card.price_cents, lot.strip(), pool(session, pile_id=pile_id)
    if cost_cents < 0:
        raise BookkeepingError("The cost can't be negative.")
    average = _cost_to_take(session, 1, pile_id)
    if not sees_cost:
        cost_cents = average
        card = replace(card, price_cents=average)
    if cost_cents > left.cost_cents:
        raise BookkeepingError(f"Only {dollars(left.cost_cents)} is left in the low-value pile.", Figures.COST)
    if left.cards == 1 and cost_cents != left.cost_cents:
        raise BookkeepingError(
            f"This is the last card in the pile, so it takes the {dollars(left.cost_cents)} left.", Figures.COST
        )
    if lot:
        lot_shares.check_can_take(session, lot, 1, cost_cents)
        known = lot_date(session, lot)
        bought_on = known.day if known.has_dates else bought_on
    elif pile_id is None and cost_cents > (unclaimed := max(lot_shares.unclaimed_cost_cents(session), 0)):
        raise BookkeepingError(
            f"Only {dollars(unclaimed)} of the pile isn't from a lot. Pick the lot it came from.", Figures.COST
        )
    created = create_new_card(session, card, bought_on)
    created.lot = lot
    use_one_spelling(session, user)
    return _record(
        session, user, LowValueMoveKind.CARD, move_date, -1, -cost_cents, card=created, lot=lot, pile_id=pile_id
    )


def give_away(
    session: Session,
    user: User | None,
    *,
    move_date: date,
    cards: int,
    note: str = "",
    show_id: int | None = None,
    post_now: bool = False,
    pile_id: int | None = None,
) -> LowValueMove:
    """Cards given to viewers or buyers as marketing: debit 6000 Advertising, credit 1290 with their cost."""
    require(user, "record giveaways", Permission.BULK_CHANGE, Permission.SELL)
    check_own_pile(session, pile_id)
    cost_cents = _cost_to_take(session, cards, pile_id)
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
        session,
        user,
        LowValueMoveKind.GIVEAWAY,
        move_date,
        -cards,
        -cost_cents,
        note,
        entry=entry,
        show_id=show_id,
        pile_id=pile_id,
    )


def write_off(
    session: Session,
    user: User | None,
    *,
    move_date: date,
    cards: int,
    note: str,
    post_now: bool = False,
    pile_id: int | None = None,
    owed_cents: int = 0,
) -> LowValueMove:
    """Cards that were lost, damaged or thrown away: debit 5000, credit 1290 with their cost. A lot they came from keeps
    its cost, because it says what was paid. Someone else's cards have no cost: ``owed_cents`` is what we agreed to pay
    their owner for them, which is a loss too, and money we owe."""
    require(user, "write off low-value cards", Permission.BULK_CHANGE)
    if not note.strip():
        raise BookkeepingError("Say what happened, in a few words.")
    pile = check_pile(session, pile_id)
    cost_cents = _cost_to_take(session, cards, pile_id)
    if pile is None or pile.consignment is None:
        if owed_cents:
            raise BookkeepingError("These cards are ours, so nobody is owed anything for them.")
        return _book_lost(session, user, move_date, cards, cost_cents, note, post_now, pile_id)
    if owed_cents < 0:
        raise BookkeepingError("What we owe can't be below $0.")
    entry = None
    if owed_cents:
        owner = pile.consignment.contact
        words = f"Lost, belonged to {owner.name}: {cards:,} x {pile.name}"[:255]
        cost_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
        owed_id = consigned_sales.account_id(session, acct.OWED_TO_CONSIGNORS)
        entry = book(
            session,
            user,
            entry_date=move_date,
            reference=words[:160],
            source=EntrySource.CONSIGNMENT,
            channel=Channel.CONSIGNMENT,
            contact_id=owner.id,
            lines=[
                LineInput(cost_id, debit_cents=owed_cents, description=words),
                LineInput(owed_id, credit_cents=owed_cents, description=words),
            ],
            post_now=post_now,
        )
    else:
        ledger.require_open_period(session, move_date)
    move = _record(session, user, LowValueMoveKind.LOST, move_date, -cards, 0, note, entry=entry, pile_id=pile_id)
    move.owed_cents = owed_cents
    session.flush()
    return move


def give_back(
    session: Session, user: User | None, *, move_date: date, cards: int, note: str = "", pile_id: int
) -> LowValueMove:
    """Unsold cards of someone else's pile went back to them. They were never ours, so nothing is booked."""
    require(user, "give back consigned cards", Permission.EDIT_CARDS)
    pile = check_pile(session, pile_id)
    if pile.consignment is None:
        raise BookkeepingError(f"The cards in {pile.name} are ours, so there is nobody to give them back to.")
    if move_date < pile.consignment.start_date:
        raise BookkeepingError("Cards can't go back before they came in.")
    _cost_to_take(session, cards, pile_id)
    return _record(session, user, LowValueMoveKind.WENT_BACK, move_date, -cards, 0, note, pile_id=pile_id)


def recount(
    session: Session,
    user: User | None,
    *,
    count_date: date,
    counted: int,
    are_gone: bool,
    post_now: bool = False,
    pile_id: int | None = None,
) -> LowValueMove:
    """Somebody counted the pile. With ``are_gone`` the missing cards are written off. Without it the old number was
    only a guess: the count changes, the cost stays, and nothing is booked. More cards than expected never add cost."""
    require(user, "count the low-value cards", Permission.BULK_CHANGE)
    if counted < 0:
        raise BookkeepingError("The count can't be negative.")
    pile = check_pile(session, pile_id)
    if are_gone and pile is not None and pile.consignment is not None:
        raise BookkeepingError(f"These belong to {pile.consignment.contact.name}. Mark them lost, with what we owe.")
    expected = pool(session, count_date, pile_id=pile_id)
    missing = expected.cards - counted
    if not missing:
        raise BookkeepingError(f"That is what CARDLOT expected: {counted:,}. There is nothing to change.")
    note = f"Counted {counted:,}, expected {expected.cards:,}"
    if are_gone:
        if missing < 0:
            raise BookkeepingError("There are more cards than expected, so none are gone.")
        move = _book_lost(session, user, count_date, missing, expected.cost_of(missing), note, post_now, pile_id)
    else:
        if not counted and expected.cost_cents:
            raise BookkeepingError("An empty pile can't have a cost. Choose that the cards are gone.")
        ledger.require_open_period(session, count_date)
        move = _record(session, user, LowValueMoveKind.COUNTED, count_date, -missing, 0, note, pile_id=pile_id)
    require_possible_pool(session)
    return move


def _book_lost(
    session: Session,
    user: User | None,
    move_date: date,
    cards: int,
    cost_cents: int,
    note: str,
    post_now: bool,
    pile_id: int | None,
) -> LowValueMove:
    entry = None
    if cost_cents:
        entry = _book_cost(
            session,
            user,
            move_date,
            f"Written off: {cards:,} low-value cards, {note.strip()}",
            debit=acct.account_id(session, acct.COST_OF_GOODS_SOLD),
            credit=acct.account_id(session, acct.CARD_INVENTORY),
            cost_cents=cost_cents,
            source=EntrySource.WRITE_OFF,
            post_now=post_now,
        )
    else:
        ledger.require_open_period(session, move_date)
    return _record(
        session, user, LowValueMoveKind.LOST, move_date, -cards, -cost_cents, note, entry=entry, pile_id=pile_id
    )


def sold_by_count(
    session: Session,
    user: User | None,
    *,
    entry: JournalEntry,
    cards: int,
    cost_cents: int,
    note: str = "",
    pile_id: int | None = None,
) -> LowValueMove:
    """Cards sold straight from the pile. ``entry`` is the sale's, which books their cost, so they come back with it."""
    kind = LowValueMoveKind.SOLD
    return _record(session, user, kind, entry.entry_date, -cards, -cost_cents, note, entry=entry, pile_id=pile_id)


def came_back(
    session: Session,
    user: User | None,
    *,
    day: date,
    entry: JournalEntry | None,
    cards: int,
    cost_cents: int,
    note: str = "",
    pile_id: int | None = None,
) -> LowValueMove:
    """Cards a buyer sent back, at what they cost when they were sold. ``entry`` is the refund's, which books it.
    None: nothing to book."""
    kind = LowValueMoveKind.RETURNED
    return _record(session, user, kind, day, cards, cost_cents, note, entry=entry, pile_id=pile_id)


def undo(session: Session, user: User | None, move_id: int, today: date) -> None:
    """Take a move back: a draft entry is deleted, a posted one is reversed today, and a binder or a card goes back."""
    require(user, "undo low-value card changes", Permission.BULK_CHANGE, Permission.REFUND)
    move = next((each for each in moves(session) if each.id == move_id), None)
    if move is None:
        raise NotFound("That change does not exist, or it is already undone.")
    if move.kind == LowValueMoveKind.SOLD:
        raise BookkeepingError(
            "These cards are part of a sale. Undo it in Events, or refund it under Returns and lost cards."
        )
    if move.kind == LowValueMoveKind.RETURNED:
        raise BookkeepingError("These cards came back with a refund, which has no undo.")
    left = pool(session, pile_id=move.pile_id)
    _require_possible(Pool(left.cards - move.cards, left.cost_cents - move.cost_cents))
    lot_shares.require_covered(session, leaving=move)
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
            _put_card_back(session, move)  # the move goes with it
        else:
            session.delete(move)
            session.flush()
    audit.log(session, user, "low_value.undo", "low_value_move", move_id, detail)


def require_possible_pool(session: Session) -> None:
    """Call after taking out cards that were added: others may have left the pile since."""
    for left in each_pile(session).values():
        _require_possible(left)
    lot_shares.require_covered(session)


def _require_no_cost(pile: LowValuePile | None, cost_cents: int, payment: Payment | None) -> None:
    if pile is not None and pile.consignment is not None and (cost_cents or payment):
        raise BookkeepingError(f"The cards in {pile.name} aren't ours, so they have no cost.")


def _require_possible(left: Pool) -> None:
    if left.cards < 0 or left.cost_cents < 0 or (left.cards == 0 and left.cost_cents):
        raise BookkeepingError("Some of these cards already went into binders, giveaways or sales. Undo those first.")


def _unsold_cards_cost(session: Session) -> int:
    cost = select(func.coalesce(func.sum(Card.cost_cents), 0)).where(Card.status.in_(UNSOLD_STATUSES))
    return int(session.scalar(cost))


def _cost_to_take(session: Session, cards: int, pile_id: int | None) -> int:
    left = pool(session, pile_id=pile_id)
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
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=source,
        lines=_cost_lines(debit, credit, cost_cents),
        channel=channel,
        post_now=post_now,
    )


def _cost_lines(debit: int, credit: int, cost_cents: int) -> list[LineInput]:
    return [
        LineInput(debit, debit_cents=cost_cents, description=POOL_DESCRIPTION),
        LineInput(credit, credit_cents=cost_cents, description=POOL_DESCRIPTION),
    ]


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
    lot: str = "",
    pile_id: int | None = None,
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
        lot=lot,
        pile_id=pile_id,
    )
    session.add(move)
    session.flush()
    audit.log(session, user, f"low_value.{kind.value}", "low_value_move", move.id, f"{cards} cards, {cost_cents} cents")
    return move


def _put_card_back(session: Session, move: LowValueMove) -> None:
    """Only a binder or card nothing else refers to: once it was sold, shown or booked, its history needs the card."""
    card_id, made = move.card_id, move.card
    in_use = (
        made.status != CardStatus.HOLD
        or session.scalar(select(WhatnotShowCard.id).where(WhatnotShowCard.card_id == card_id).limit(1))
        or session.scalar(select(ConsignmentCard.id).where(ConsignmentCard.card_id == card_id).limit(1))
        or session.scalar(select(JournalLine.id).where(JournalLine.card_id == card_id).limit(1))
        or session.scalar(select(Card.id).where(Card.id == card_id, Card.id.in_(sold_in_app())))
    )
    if in_use:
        why = "cannot be taken apart" if move.kind == LowValueMoveKind.BINDER else "can't go back in the pile"
        raise BookkeepingError(f"{made.serial} is listed, or was sold, consigned or in a Whatnot show, so it {why}.")
    session.execute(delete(CardPhoto).where(CardPhoto.card_id == card_id))
    session.delete(made)
    session.flush()
