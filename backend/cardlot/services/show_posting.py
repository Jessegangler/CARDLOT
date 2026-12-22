"""What of a card show is not in the books yet. Every sale, buy and trade is a draft while the show is on, and so is the
cash count, whoever enters it. After the show one OK books all of it (show_booking.py, #273)."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..models import CardShow, CardShowBuy, CardShowSale, EntryStatus, JournalEntry, JournalLine


def waiting(session: Session, show: CardShow) -> list[JournalEntry]:
    """The show's drafts: its sales, its buys and trades, and the cash count."""
    entries = [each.entry for each in [*show.sales, *show.buys]]
    if show.entry_id:
        entries.append(session.get(JournalEntry, show.entry_id))
    return [entry for entry in entries if entry is not None and entry.status == EntryStatus.DRAFT]


def is_booked(session: Session, show: CardShow) -> bool:
    """Someone gave the final OK, so what is changed from now on goes into the books at once."""
    return show.closed_at is not None and not waiting(session, show)


def shows_to_wrap_up(session: Session) -> list[CardShow]:
    """The show that is on, and the finished ones without the final OK, the oldest first."""
    drafts = select(JournalEntry.id).where(JournalEntry.status == EntryStatus.DRAFT)
    has_drafts = or_(
        CardShow.id.in_(select(CardShowSale.show_id).where(CardShowSale.entry_id.in_(drafts))),
        CardShow.id.in_(select(CardShowBuy.show_id).where(CardShowBuy.entry_id.in_(drafts))),
        CardShow.entry_id.in_(drafts),
    )
    unfinished = or_(CardShow.closed_at.is_(None), has_drafts)
    return list(session.scalars(select(CardShow).where(CardShow.planned.is_(False), unfinished).order_by(CardShow.id)))


def names_by_card(session: Session, card_ids: list[int]) -> dict[int, str]:
    """For the cards that came in or went out at a show that isn't in the books yet: the name of that show."""
    names: dict[int, str] = {}
    for row in (CardShowSale, CardShowBuy):
        names |= dict(
            session.execute(
                select(JournalLine.card_id, CardShow.name)
                .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
                .join(row, row.entry_id == JournalEntry.id)
                .join(CardShow, CardShow.id == row.show_id)
                .where(JournalEntry.status == EntryStatus.DRAFT, JournalLine.card_id.in_(card_ids))
            ).all()
        )
    return names
