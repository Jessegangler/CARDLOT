"""Shared last step of every event: save the entry as Draft, and post it at once when the approver asks."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date

from sqlalchemy.orm import Session

from ..models import Channel, EntrySource, JournalEntry, User
from . import ledger


def book(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    source: EntrySource,
    lines: Sequence[ledger.LineInput],
    channel: Channel = Channel.NONE,
    contact_id: int | None = None,
    post_now: bool = False,
) -> JournalEntry:
    """B0: anyone can start a draft; only Jesse posts. ``post_now`` from anyone else is refused."""
    entry = ledger.create_draft(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=source,
        lines=[line for line in lines if line.debit_cents or line.credit_cents],
        channel=channel,
        contact_id=contact_id,
    )
    if post_now:
        ledger.post_entry(session, user, entry)
    return entry
