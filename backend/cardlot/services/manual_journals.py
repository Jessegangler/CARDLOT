"""Accounting > Manual journals, as Xero has it: list, write, change, void, and the history of each journal (B0).

What the page lists:
* journals written by hand, the cost of goods sold (COGS) journals the app writes for each payout, and the write-offs of
  lost or damaged cards, which are COGS journals too;
* the manual journals that came over from Xero, COGS ones included (the Journal Report marks them "- Manual");
* every other draft, because this is where Jesse posts them.

Xero's "void" takes a posted journal back out of the books. Here nothing posted is ever changed (B0), so voiding posts
the mirror image on the journal's own date: every report reads as if the journal never happened, and both stay on file.
The pair shows as one journal, Voided. A reversal on any other date is a journal of its own, as in Xero.
"""

from __future__ import annotations

import enum
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, selectinload

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import AuditLog, EntrySource, EntryStatus, JournalEntry, JournalLine, Receipt, User
from ..permissions import Permission, require
from . import ebay_payouts, entry_undo, ledger
from .booking import book
from .go_live import XERO_REFERENCE_PREFIX

XERO_REFERENCE_PARTS = re.compile(rf"^{XERO_REFERENCE_PREFIX}(?P<journal_id>\d+): (?P<title>.*)$", re.DOTALL)
XERO_MANUAL_TITLE = re.compile(r"^(?P<narration>.*) - Manual(?:, Reversal of ID (?P<reverses>\d+))?$", re.DOTALL)
OWN_SOURCES = (EntrySource.MANUAL, EntrySource.COGS, EntrySource.WRITE_OFF)
# Receipts are logged under "entry", everything else about a journal under "journal_entry".
HISTORY_OBJECT_TYPES = ("journal_entry", "entry")
NOTE_ACTION = "entry.note"


class JournalStatus(enum.StrEnum):
    """Xero's three. Reconciled and locked entries are Posted here."""

    DRAFT = "draft"
    POSTED = "posted"
    VOIDED = "voided"


class BulkAction(enum.StrEnum):
    POST = "post"
    DELETE = "delete"
    VOID = "void"


@dataclass(frozen=True)
class Journal:
    """A row of the list. ``xero_journal_id`` is its number in Xero, for one that came over from there."""

    entry: JournalEntry
    narration: str
    status: JournalStatus
    xero_journal_id: int | None = None


@dataclass(frozen=True)
class _XeroTitle:
    journal_id: int
    narration: str
    reverses_journal_id: int | None


def list_journals(session: Session) -> list[Journal]:
    """Every journal on the page, newest first."""
    entries = session.scalars(
        select(JournalEntry)
        .where(
            or_(
                JournalEntry.source.in_((*OWN_SOURCES, EntrySource.REVERSAL, EntrySource.XERO_HISTORY)),
                JournalEntry.status == EntryStatus.DRAFT,
            )
        )
        .options(selectinload(JournalEntry.lines).joinedload(JournalLine.account))
        .order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
    ).all()
    return sorted(
        [*_own_journals(entries), *_xero_journals(entries)],
        key=lambda journal: (journal.entry.entry_date, journal.entry.id),
        reverse=True,
    )


def create_journal(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    lines: Sequence[ledger.LineInput],
    post_now: bool = False,
) -> JournalEntry:
    """B7 A2: manual journals are the approver's only."""
    require(user, "make manual journals", Permission.POST)
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.MANUAL,
        lines=lines,
        post_now=post_now,
    )


def edit_journal(
    session: Session,
    user: User | None,
    entry: JournalEntry,
    *,
    entry_date: date,
    reference: str,
    lines: Sequence[ledger.LineInput],
    post_now: bool = False,
) -> JournalEntry:
    """Change a journal written by hand. A draft is changed in place. A posted one is voided and posted again with the
    changes, as Xero does behind its Edit button, so what the books said before stays on file. Returns the journal
    that now holds the changes; attached files move to it."""
    require(user, "change manual journals", Permission.POST)
    _require_written_by_hand(entry, "changed")
    if entry.status == EntryStatus.DRAFT:
        ledger.update_draft(session, user, entry, entry_date=entry_date, reference=reference, lines=lines)
        return ledger.post_entry(session, user, entry) if post_now else entry
    void_journal(session, user, entry)
    changed = create_journal(session, user, entry_date=entry_date, reference=reference, lines=lines, post_now=True)
    session.execute(update(Receipt).where(Receipt.entry_id == entry.id).values(entry_id=changed.id))
    audit.log(session, user, "entry.replace", "journal_entry", changed.id, f"Replaces entry {entry.id}")
    return changed


def apply_to_all(session: Session, user: User | None, action: BulkAction, entry_ids: Sequence[int]) -> int:
    """One button for the ticked journals. All of them or none: the first problem stops it, naming the journal."""
    if not entry_ids:
        raise BookkeepingError("Tick at least one journal.")
    for entry_id in dict.fromkeys(entry_ids):
        entry = session.get(JournalEntry, entry_id)
        if entry is None:
            raise NotFound(f"Entry {entry_id} does not exist.")
        _ACTIONS[action](session, user, entry)
    return len(set(entry_ids))


def post_entry(session: Session, user: User | None, entry: JournalEntry) -> JournalEntry:
    """Post one draft of any kind from the bookkeeping screens. A payout's drafts are posted in Payouts: that checks
    them, posts the sales and the cost together, and marks the payout as posted, so it is never booked twice."""
    if ebay_payouts.is_waiting_payout_entry(session, entry):
        raise BookkeepingError(f"'{entry.reference}' belongs to a payout. Approve that payout in Payouts instead.")
    return ledger.post_entry(session, user, entry)


def void_journal(session: Session, user: User | None, entry: JournalEntry) -> JournalEntry:
    """Take a posted manual journal out of the books by reversing it on its own date."""
    require(user, "void journals", Permission.POST)
    _require_written_by_hand(entry, "voided")
    if entry.status == EntryStatus.RECONCILED:
        raise BookkeepingError(f"'{entry.reference}' is matched to a bank line, so it can't be changed or voided.")
    ledger.reverse_entry(session, user, entry, entry.entry_date)
    audit.log(session, user, "entry.void", "journal_entry", entry.id, entry.reference)
    return entry


def history(session: Session, entry_id: int) -> list[AuditLog]:
    """Who did what to the entry and when, and the notes people left on it. Newest first."""
    return list(
        session.scalars(
            select(AuditLog)
            .where(AuditLog.object_type.in_(HISTORY_OBJECT_TYPES), AuditLog.object_id == str(entry_id))
            .order_by(AuditLog.id.desc())
        )
    )


def add_note(session: Session, user: User | None, entry: JournalEntry, note: str) -> None:
    require(user, "add notes to journals", Permission.KEEP_BOOKS)
    if not note.strip():
        raise BookkeepingError("The note is empty.")
    audit.log(session, user, NOTE_ACTION, "journal_entry", entry.id, note.strip())


def _own_journals(entries: Sequence[JournalEntry]) -> list[Journal]:
    """The app's own journals. A void's mirror image is left out: the journal it takes back shows as Voided."""
    by_id = {entry.id: entry for entry in entries}
    journals = []
    for entry in entries:
        if entry.source == EntrySource.XERO_HISTORY:
            continue
        reversed_entry = by_id.get(entry.reverses_entry_id)
        if entry.source == EntrySource.REVERSAL and (
            reversed_entry is None
            or reversed_entry.source not in OWN_SOURCES
            or reversed_entry.entry_date == entry.entry_date
        ):
            continue
        reversal = by_id.get(entry.reversed_by_entry_id)
        if entry.status == EntryStatus.DRAFT:
            status = JournalStatus.DRAFT
        elif reversal is not None and reversal.entry_date == entry.entry_date:
            status = JournalStatus.VOIDED
        else:
            status = JournalStatus.POSTED
        journals.append(Journal(entry, entry.reference, status))
    return journals


def _xero_journals(entries: Sequence[JournalEntry]) -> list[Journal]:
    """Xero's manual journals, as its own page lists them.

    Its Journal Report keeps a voided journal as the journal plus a reversal of the same date, and an edited one as
    the journal, a reversal, and right after it the journal again with the changes. So a voided journal shows once,
    as Voided, and an edited one shows once, as it ended up."""
    titled = [(entry, _read_xero_title(entry)) for entry in entries if entry.source == EntrySource.XERO_HISTORY]
    manual = {title.journal_id: (entry, title) for entry, title in titled if title is not None}
    voided, left_out = set(), set()
    for journal_id, (entry, title) in manual.items():
        reversed_journal = manual.get(title.reverses_journal_id)
        if reversed_journal is None or reversed_journal[0].entry_date != entry.entry_date:
            continue
        left_out.add(journal_id)
        _, next_title = manual.get(journal_id + 1, (None, None))
        was_edited = next_title is not None and next_title.narration == reversed_journal[1].narration
        (left_out if was_edited else voided).add(title.reverses_journal_id)
    return [
        Journal(
            entry,
            title.narration,
            JournalStatus.VOIDED if journal_id in voided else JournalStatus.POSTED,
            xero_journal_id=journal_id,
        )
        for journal_id, (entry, title) in manual.items()
        if journal_id not in left_out
    ]


def _read_xero_title(entry: JournalEntry) -> _XeroTitle | None:
    """What "Xero journal 12: Reversed: Test title - Manual, Reversal of ID 11" says; None when the journal
    was not written by hand in Xero."""
    reference = XERO_REFERENCE_PARTS.match(entry.reference)
    title = XERO_MANUAL_TITLE.match(reference["title"]) if reference else None
    if title is None:
        return None
    return _XeroTitle(
        journal_id=int(reference["journal_id"]),
        narration=title["narration"],
        reverses_journal_id=int(title["reverses"]) if title["reverses"] else None,
    )


def _require_written_by_hand(entry: JournalEntry, done: str) -> None:
    if entry.source == EntrySource.XERO_HISTORY:
        raise BookkeepingError(f"This journal came over from Xero, so it can't be {done}. Copy it, or add a new one.")
    if entry.source != EntrySource.MANUAL:
        raise BookkeepingError(
            f"'{entry.reference}' was not written by hand, so it can't be {done} here. Fix it on the screen that "
            "made it."
        )


_ACTIONS = {
    BulkAction.POST: post_entry,
    BulkAction.DELETE: entry_undo.delete_draft,
    BulkAction.VOID: void_journal,
}
