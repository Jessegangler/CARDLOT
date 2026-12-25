"""Piles of low-value cards with a name of their own (#481): "Dollar box", "Quarter box".

They are the same low-value cards (services/low_value_cards.py), kept apart: each pile has its own count and cost, so
its cards leave at its own average. A move without a pile belongs to the one that has no name, as before there were
others. That one is what card shows and Whatnot sell from, and the only one that goes by lot.

A pile can also belong to someone else. It came in with a consignment (services/consignments.py), has no cost and never
counts as our stock. We only sell from it, by count, and owe its owner their part (services/consigned_sales.py).
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Consignment, LowValuePile, User
from ..money import dollars
from ..permissions import Permission, require
from .card_names import name_key


def every_pile(session: Session) -> list[LowValuePile]:
    return list(session.scalars(select(LowValuePile).order_by(LowValuePile.name_key)))


def check_pile(session: Session, pile_id: int | None, lot: str = "") -> LowValuePile | None:
    """The pile that cards go in or out of, when they can. None is the one without a name."""
    if pile_id is None:
        return None
    pile = session.get(LowValuePile, pile_id)
    if pile is None:
        raise NotFound("That pile does not exist.")
    if lot.strip():
        raise BookkeepingError("Only the low-value cards without a pile name go by lot.")
    return pile


def check_own_pile(session: Session, pile_id: int | None, lot: str = "") -> LowValuePile | None:
    """The same, for what can only be done with cards of our own."""
    pile = check_pile(session, pile_id, lot)
    if pile is not None and pile.consignment is not None:
        owner = pile.consignment.contact.name
        raise BookkeepingError(f"The cards in {pile.name} belong to {owner}. We can only sell them or give them back.")
    return pile


def save_pile(
    session: Session,
    user: User | None,
    name: str,
    asking_price_cents: int | None,
    pile_id: int | None = None,
    deal: Consignment | None = None,
) -> LowValuePile:
    """A new pile, or another name or asking price per card for one. Its cards and their cost stay as they are. ``deal``
    is the consignment that a new pile of someone else's cards came in with."""
    needed = (Permission.BUY, Permission.IMPORT_CARDS) if deal is None else (Permission.EDIT_CARDS,)
    require(user, "name piles", *needed)
    name = " ".join(name.split())
    if not name:
        raise BookkeepingError("Give the pile a name.")
    if asking_price_cents is not None and asking_price_cents <= 0:
        raise BookkeepingError("The asking price has to be more than $0. Leave it empty when there is none.")
    pile = check_pile(session, pile_id) or LowValuePile()
    key = name_key(name)
    same = session.scalar(select(LowValuePile).where(LowValuePile.name_key == key))
    if same is not None and same.id != pile_id:
        raise BookkeepingError(f'There is a pile called "{same.name}" already.')
    pile.name, pile.name_key, pile.asking_price_cents = name, key, asking_price_cents
    pile.consignment = pile.consignment or deal
    session.add(pile)
    session.flush()
    asking = "no asking price" if asking_price_cents is None else f"{dollars(asking_price_cents)} a card"
    audit.log(session, user, "low_value.pile", "low_value_pile", pile.id, f"{name}, {asking}")
    return pile
