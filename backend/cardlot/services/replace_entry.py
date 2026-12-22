"""Changing something that was saved before, from the screen that made it. A draft is changed in place. A posted entry
is taken back on its own date and posted again with the changes, so what the books said before stays on file (B0)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date

from sqlalchemy import update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import EntryStatus, JournalEntry, Receipt, User
from . import ledger
from .booking import book


def replace_entry(
    session: Session,
    user: User | None,
    entry: JournalEntry,
    *,
    entry_date: date,
    reference: str,
    lines: Sequence[ledger.LineInput],
) -> JournalEntry:
    """Returns the entry that now holds the changes. Attached files move to it."""
    if entry.status == EntryStatus.DRAFT:
        return ledger.update_draft(session, user, entry, entry_date=entry_date, reference=reference, lines=lines)
    take_back(session, user, entry)
    changed = book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=entry.source,
        lines=lines,
        channel=entry.channel,
        contact_id=entry.contact_id,
        post_now=True,
    )
    session.execute(update(Receipt).where(Receipt.entry_id == entry.id).values(entry_id=changed.id))
    audit.log(session, user, "entry.replace", "journal_entry", changed.id, f"Replaces entry {entry.id}")
    return changed


def take_back(session: Session, user: User | None, entry: JournalEntry) -> None:
    """Out of the books as if it never happened: a draft is deleted, a posted entry is reversed on its own date."""
    if entry.status == EntryStatus.DRAFT:
        ledger.delete_draft(session, user, entry)
        return
    if entry.status == EntryStatus.RECONCILED:
        raise BookkeepingError(f"'{entry.reference}' is matched to a bank line, so it can't be changed or undone.")
    ledger.reverse_entry(session, user, entry, entry.entry_date)
