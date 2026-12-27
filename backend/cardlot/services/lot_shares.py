"""The part of the low-value pile that came from a lot (services/low_value_cards.py).

A collection bought for one price is often only partly logged: the rest of its cards are in the pile. A share says how
much of the pile's cost came from that lot, so the lot costs what was paid for it. It is only a label on cost the pile
already has: it never books anything, and never changes the pile's count or cost.

A share is what was marked by hand, plus the cards put in the pile for that lot, less the cards and binders since taken
out for it. Those are in the lot as cards of their own, so the lot's cost stays the same. Cards given away or sold by
count don't lower it, because it says what the lot cost, not what is left. The moves are always added up again, so
undoing one, or the entry behind it, puts the share right by itself.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, Figures
from ..models import Card, JournalEntry, LowValueLotShare, LowValueMove, LowValueMoveKind, User
from ..money import dollars
from ..permissions import Permission, require
from .card_names import name_key


@dataclass(frozen=True)
class LotShare:
    lot: str
    cost_cents: int
    cards: int | None  # None: nobody counted them


def lot_shares(session: Session) -> dict[str, LotShare]:
    """Every lot with a share, by its ``name_key``."""
    moved = _moved(session)
    marked = {row.lot_key: row for row in session.scalars(select(LowValueLotShare))}
    shares = {}
    for key in {**moved, **marked}:
        row, from_moves = marked.get(key), moved.get(key, LotShare("", 0, 0))
        if row is None:
            shares[key] = from_moves
        else:
            cards = None if row.cards is None else row.cards + from_moves.cards
            shares[key] = LotShare(row.lot, row.cost_cents + from_moves.cost_cents, cards)
    return shares


def set_share(session: Session, user: User | None, lot: str, cost_cents: int, cards: int | None = None) -> None:
    """Say how much of the pile's cost came from ``lot``, and how many cards if they were counted. 0 takes it off."""
    require(user, "say what a lot cost", Permission.BUY)
    lot = " ".join(lot.split())
    if not lot:
        raise BookkeepingError("Say which lot.")
    if cost_cents < 0:
        raise BookkeepingError("The amount can't be negative.")
    if cards is not None and cards < 1:
        raise BookkeepingError("Say how many cards there are, or leave it empty.")
    key = name_key(lot)
    now = lot_shares(session).get(key, LotShare(lot, 0, None))
    room = unclaimed_cost_cents(session) + now.cost_cents
    if cost_cents > room:
        raise BookkeepingError(
            f"The low-value pile has {dollars(max(room, 0))} that isn't marked as from another lot, less than "
            f"{dollars(cost_cents)}. Add this lot's cards to the pile first, or lower the amount.",
            Figures.COST,
        )
    row = session.scalars(select(LowValueLotShare).where(LowValueLotShare.lot_key == key)).first()
    if row is None:
        row = LowValueLotShare(lot=_spelling_on_cards(session, key) or lot, lot_key=key, cost_cents=0)
        session.add(row)
    moved = _moved(session).get(key, LotShare(lot, 0, 0))
    row.cost_cents = cost_cents - moved.cost_cents
    row.cards = None if cards is None or not cost_cents else cards - moved.cards
    if row.cost_cents == 0 and not row.cards:
        session.delete(row)
    session.flush()
    audit.log(session, user, "low_value.lot", "lot", row.lot, f"{row.lot}, {dollars(cost_cents)}")


def unclaimed_cost_cents(session: Session) -> int:
    """How much of the cost ever put in the pile is not marked as from a lot, and not logged as a card of its own."""
    without_a_lot = LowValueMove.kind.in_((LowValueMoveKind.ADDED, LowValueMoveKind.CARD)), LowValueMove.lot == ""
    not_named = LowValueMove.pile_id.is_(None)  # a pile with a name has no lots
    cost = standing(select(func.coalesce(func.sum(LowValueMove.cost_cents), 0)).where(*without_a_lot, not_named))
    marked = select(func.coalesce(func.sum(LowValueLotShare.cost_cents), 0))
    return session.scalar(cost) - session.scalar(marked)


def require_covered(session: Session, leaving: LowValueMove | None = None) -> None:
    """Every share needs its cost in the pile. ``leaving`` is a move about to be undone, counted as gone."""
    shares = {key: share.cost_cents for key, share in lot_shares(session).items()}
    shares[""] = unclaimed_cost_cents(session)
    if leaving is not None and leaving.pile_id is None and leaving.kind == LowValueMoveKind.ADDED:
        shares[name_key(leaving.lot)] -= leaving.cost_cents
    if min(shares.values()) < 0:
        raise BookkeepingError("Part of this cost is marked as from a lot. Lower that lot's amount first.")


def check_can_take(session: Session, lot: str, cards: int, cost_cents: int) -> None:
    """Whether this many cards at this cost can leave the pile as part of ``lot``."""
    share = lot_shares(session).get(name_key(lot))
    if share is None or not share.cost_cents:
        raise BookkeepingError(f'"{lot}" has no low-value cards. Say what you paid for the whole lot first.')
    if share.cards is not None and cards > share.cards:
        raise BookkeepingError(f'Only {share.cards:,} low-value cards are left from "{share.lot}".')
    if cost_cents > share.cost_cents:
        raise BookkeepingError(
            f'Only {dollars(share.cost_cents)} is left in low-value cards from "{share.lot}", '
            f"less than {dollars(cost_cents)}.",
            Figures.COST,
        )


def standing(query: Select) -> Select:
    """Leaves out the moves whose entry was reversed."""
    return query.outerjoin(JournalEntry, JournalEntry.id == LowValueMove.entry_id).where(
        or_(LowValueMove.entry_id.is_(None), JournalEntry.reversed_by_entry_id.is_(None))
    )


def _moved(session: Session) -> dict[str, LotShare]:
    """What went in the pile for each lot, less what came out for it."""
    totals: dict[str, LotShare] = {}
    for move in session.scalars(standing(select(LowValueMove)).where(LowValueMove.lot != "").order_by(LowValueMove.id)):
        key = name_key(move.lot)
        so_far = totals.get(key, LotShare(move.lot, 0, 0))
        totals[key] = LotShare(so_far.lot, so_far.cost_cents + move.cost_cents, so_far.cards + move.cards)
    return totals


def _spelling_on_cards(session: Session, key: str) -> str:
    lots = session.scalars(select(Card.lot).where(Card.lot != "").distinct())
    return next((lot for lot in lots if name_key(lot) == key), "")
