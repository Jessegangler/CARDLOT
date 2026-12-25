"""DEVELOPMENT TOOLS (#258), removed before go-live (see README.md here): empty the inventory, so the sheet can be
imported again.

The books stay as they are. Cards sold in the app stay too, because their sales and payouts need them.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .. import audit
from ..models import Card, CardPhoto, JournalLine, User, WhatnotShow, WhatnotShowCard
from ..permissions import Permission, require
from ..services.cards import sold_in_app


@dataclass(frozen=True)
class ClearedInventory:
    removed: int
    kept: int


def clear_inventory(session: Session, user: User) -> ClearedInventory:
    """Take every card out except those sold in the app. Journal lines keep their amounts and words, and only lose
    the link to the card. Photo files stay on disk, so a restored backup still has them."""
    require(user, "empty the inventory", Permission.IMPORT_CARDS)
    gone = select(Card.id).where(Card.id.not_in(sold_in_app()))
    session.execute(update(JournalLine).where(JournalLine.card_id.in_(gone)).values(card_id=None))
    for table in (CardPhoto, WhatnotShowCard):
        session.execute(delete(table).where(table.card_id.in_(gone)))
    session.execute(delete(WhatnotShow).where(WhatnotShow.id.not_in(select(WhatnotShowCard.show_id))))
    removed = session.execute(delete(Card).where(Card.id.not_in(sold_in_app()))).rowcount
    kept = session.scalar(select(func.count(Card.id)))
    audit.log(session, user, "cards.clear", "card", "", f"{removed} cards removed for testing, {kept} kept")
    return ClearedInventory(removed=removed, kept=kept)
