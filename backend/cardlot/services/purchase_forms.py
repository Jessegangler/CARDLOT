"""Saving the same New Purchase, Bulk add or Trade form twice books it once (#524). When the answer to a save gets
lost, the screen can't know it worked, so the same form comes again."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import start_transaction
from ..errors import BookkeepingError
from ..models import Card, JournalEntry, PurchaseForm, User
from ..permissions import Permission, require
from .purchases import PurchaseResult


def saved_before(
    session: Session, user: User | None, client_id: str, contents: str, what: str = "purchase"
) -> PurchaseResult | None:
    """The purchase or trade this form already made, or None. A second save waits here until the first is finished.
    Its cards are every card on the entry, so a trade's include the ones that went out."""
    require(user, f"record {what}s", Permission.BUY)
    start_transaction(session)
    form = session.scalars(select(PurchaseForm).where(PurchaseForm.client_id == client_id)).first()
    if form is None:
        return None
    again = "start a new form" + (" (in Bulk add, press Discard batch first)" if what == "purchase" else "")
    if form.entry.reversed_by_entry_id is not None:
        # Reversing it was somebody's choice, so it isn't booked again without them knowing.
        raise BookkeepingError(
            f"This {what} was already saved and then reversed in the books, so it wasn't saved again. Check that "
            f"nobody has entered it again. If it still belongs in the books, {again}."
        )
    if form.contents != contents:
        raise BookkeepingError(
            f"This {what} was already saved, before your last changes, so it wasn't saved again. To correct an amount "
            "or a card, delete its draft or reverse its entry in the books, then enter it again. If this is a "
            f"different {what}, {again}."
        )
    card_ids = [line.card_id for line in form.entry.lines if line.card_id is not None]
    cards = session.scalars(select(Card).where(Card.id.in_(card_ids)).order_by(Card.id)).all()
    return PurchaseResult(entry=form.entry, cards=list(cards))


def remember(session: Session, client_id: str, contents: str, entry: JournalEntry) -> None:
    session.add(PurchaseForm(client_id=client_id, contents=contents, entry_id=entry.id))
