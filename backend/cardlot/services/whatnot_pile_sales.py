"""Selling low-value cards by count on a Whatnot stream (#376): 25 cards from this lot for $12.

The cards sold together become one binder (services/low_value_cards.py), which is in the show and marked sold. So the
pile's count, its cost and the lot are right at once, more cards than there are can't be sold, and the binder waits for
the Whatnot payout like every card sold on a stream. Until the results are saved, the sale can be taken back.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, NotFound
from ..models import LowValueMove, LowValueMoveKind, ShowResult, User, WhatnotShow, WhatnotShowCard, utcnow
from ..permissions import Permission, require
from . import low_value_cards
from .whatnot import require_open


def sell(
    session: Session, user: User | None, show: WhatnotShow, *, cards: int, sold_cents: int, lot: str = ""
) -> WhatnotShowCard:
    """``lot`` is the lot all of them came from, or empty when they are mixed."""
    require_open(user, show)
    if sold_cents <= 0:
        raise BookkeepingError("Say what the low-value cards were sold for.")
    lot = lot.strip()
    noun = "card" if cards == 1 else "cards"
    name = f"{cards:,} low-value {noun}" + (f" from {lot}" if lot else "")
    move = low_value_cards.make_binder(
        session, user, move_date=show.show_date, cards=cards, description=name, lot=lot, show_id=show.id
    )
    row = WhatnotShowCard(
        card=move.card,
        listed_cents=sold_cents,
        position=max((each.position for each in show.cards), default=-1) + 1,
        mark=ShowResult.SOLD,
        mark_cents=sold_cents,
        marked_at=utcnow(),
    )
    show.cards.append(row)
    session.flush()
    return row


def take_back(session: Session, user: User | None, show: WhatnotShow, card_id: int) -> None:
    """The sale didn't happen: the cards go back in the pile."""
    require(user, "cancel sales", Permission.REFUND)
    require_open(user, show)
    move = _moves(session, show).get(card_id)
    row = next((each for each in show.cards if each.card_id == card_id), None)
    if move is None or row is None:
        raise NotFound("That sale from the pile does not exist, or it is already taken back.")
    session.delete(row)
    session.flush()
    session.expire(show, ["cards"])
    low_value_cards.undo(session, user, move.id, show.show_date)


def cards_sold(session: Session, show: WhatnotShow) -> dict[int, int]:
    """How many low-value cards each binder sold on this stream stands for, by card id."""
    return {card_id: -move.cards for card_id, move in _moves(session, show).items()}


def _moves(session: Session, show: WhatnotShow) -> dict[int, LowValueMove]:
    made = select(LowValueMove).where(LowValueMove.show_id == show.id, LowValueMove.kind == LowValueMoveKind.BINDER)
    return {move.card_id: move for move in session.scalars(made)}
