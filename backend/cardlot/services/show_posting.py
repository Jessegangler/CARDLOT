"""What Lucas or Jaren sold, bought and traded at a card show is a draft until Jesse posts it. Here he posts all of a
closed show at once (#233)."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import CardShow, CardShowBuy, CardShowSale, EntryStatus, JournalEntry, User
from .ledger import post_entry, require_approver


def waiting(session: Session, show: CardShow) -> list[JournalEntry]:
    """The show's drafts: its sales, its buys and trades, and the cash count."""
    entries = [each.entry for each in [*show.sales, *show.buys]]
    if show.entry_id:
        entries.append(session.get(JournalEntry, show.entry_id))
    return [entry for entry in entries if entry is not None and entry.status == EntryStatus.DRAFT]


def shows_waiting(session: Session) -> list[CardShow]:
    """The closed shows with something to post, the oldest first."""
    drafts = select(JournalEntry.id).where(JournalEntry.status == EntryStatus.DRAFT)
    has_drafts = or_(
        CardShow.id.in_(select(CardShowSale.show_id).where(CardShowSale.entry_id.in_(drafts))),
        CardShow.id.in_(select(CardShowBuy.show_id).where(CardShowBuy.entry_id.in_(drafts))),
        CardShow.entry_id.in_(drafts),
    )
    return list(
        session.scalars(select(CardShow).where(CardShow.closed_at.is_not(None), has_drafts).order_by(CardShow.id))
    )


def post_all(session: Session, user: User | None, show: CardShow) -> None:
    """All of them or none: they share one date, so a locked month stops every one."""
    require_approver(user, "post entries")
    if show.closed_at is None:
        raise BookkeepingError("Close the show first.")
    for entry in waiting(session, show):
        post_entry(session, user, entry)
    session.flush()
