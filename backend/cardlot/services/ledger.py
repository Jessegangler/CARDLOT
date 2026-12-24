"""The double-entry ledger: make drafts, post them, reverse them (flowchart B0).

Rules enforced here, not in the API or the screens:
* an entry whose debits do not equal its credits is never saved;
* only the approver (Jesse) posts and reverses;
* a posted entry is never edited or deleted: fixing it means a reversal plus a new entry;
* every change writes the audit log.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, PermissionDenied
from ..models import (
    Account,
    Channel,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    PeriodLock,
    Receipt,
    Role,
    User,
)

MIN_LINES_PER_ENTRY = 2
REVERSAL_REFERENCE_PREFIX = "Reversal of "


@dataclass(frozen=True)
class LineInput:
    """One line of a new entry. Give a debit or a credit, in cents, never both."""

    account_id: int
    debit_cents: int = 0
    credit_cents: int = 0
    description: str = ""
    card_id: int | None = None
    contact_id: int | None = None
    is_grading: bool = False  # a grading fee added to the card's cost


def require_approver(user: User | None, action: str) -> None:
    """B0: only Jesse posts, reverses and locks. A card show is the exception: see ``post_entry``."""
    if user is None or user.role != Role.APPROVER:
        raise PermissionDenied(f"Only the approver can {action}.")


def month_key(day: date) -> str:
    return f"{day:%Y-%m}"


def require_open_period(session: Session, day: date) -> None:
    """B8 A: a locked month cannot change. Only Jesse can unlock it, with a reason."""
    if session.scalars(select(PeriodLock).where(PeriodLock.month == month_key(day))).first():
        raise BookkeepingError(
            f"{month_key(day)} is locked. Date the entry in an open month, or ask the approver to unlock."
        )


def require_writer(user: User | None, action: str) -> None:
    """B0 / B11 D: the accountant's login is read-only."""
    if user is None or user.role == Role.ACCOUNTANT:
        raise PermissionDenied(f"Your login is read-only: you cannot {action}.")


def create_draft(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    source: EntrySource,
    lines: Sequence[LineInput],
    channel: Channel = Channel.NONE,
    contact_id: int | None = None,
) -> JournalEntry:
    """Save a balanced entry as Draft. Anyone can make a draft (B0); raises BookkeepingError if it is wrong."""
    if not reference.strip():
        raise BookkeepingError("Every entry needs a reference.")
    require_open_period(session, entry_date)
    _check_lines(session, lines)
    entry = JournalEntry(
        entry_date=entry_date,
        reference=reference.strip(),
        source=source,
        channel=channel,
        contact_id=contact_id,
        status=EntryStatus.DRAFT,
        created_by_id=user.id if user else None,
        lines=_journal_lines(lines),
    )
    session.add(entry)
    session.flush()
    audit.log(session, user, "entry.draft", "journal_entry", entry.id, entry.reference)
    return entry


def update_draft(
    session: Session,
    user: User | None,
    entry: JournalEntry,
    *,
    entry_date: date,
    reference: str,
    lines: Sequence[LineInput],
) -> JournalEntry:
    """Change a draft before it is posted. The same checks as a new entry; a posted entry can't be changed."""
    require_writer(user, "change drafts")
    if entry.status != EntryStatus.DRAFT:
        raise BookkeepingError(f"Entry {entry.id} is {entry.status.value}: only a draft can be changed.")
    if not reference.strip():
        raise BookkeepingError("Every entry needs a reference.")
    require_open_period(session, entry.entry_date)
    require_open_period(session, entry_date)
    _check_lines(session, lines)
    entry.entry_date = entry_date
    entry.reference = reference.strip()
    entry.lines = _journal_lines(lines)
    session.flush()
    audit.log(session, user, "entry.update", "journal_entry", entry.id, entry.reference)
    return entry


def _require_may_book(user: User | None, action: str, at_show: bool) -> None:
    """Jesse books. A card show is booked by any owner, who checks all of it and says OK (show_booking.py, #273)."""
    if at_show:
        require_writer(user, action)
    else:
        require_approver(user, action)


def post_entry(session: Session, user: User | None, entry: JournalEntry, *, at_show: bool = False) -> JournalEntry:
    """Move a Draft into the books. ``at_show``: only for the entries of a card show itself."""
    _require_may_book(user, "post entries", at_show)
    if entry.status != EntryStatus.DRAFT:
        raise BookkeepingError(f"Entry {entry.id} is {entry.status.value}, only a draft can be posted.")
    _check_balanced(entry.debit_total_cents, entry.credit_total_cents)
    require_open_period(session, entry.entry_date)
    _mark_posted(entry, user)
    audit.log(session, user, "entry.post", "journal_entry", entry.id, entry.reference)
    return entry


def delete_draft(session: Session, user: User | None, entry: JournalEntry) -> None:
    """Throw away a draft that was never posted. Posted entries can only be reversed."""
    require_writer(user, "delete drafts")
    require_open_period(session, entry.entry_date)
    if entry.status != EntryStatus.DRAFT:
        raise BookkeepingError(f"Entry {entry.id} is {entry.status.value}: reverse it instead of deleting it.")
    audit.log(session, user, "entry.delete_draft", "journal_entry", entry.id, entry.reference)
    session.execute(delete(Receipt).where(Receipt.entry_id == entry.id))
    session.delete(entry)
    try:
        session.flush()
    except IntegrityError as error:
        raise BookkeepingError(
            f"'{entry.reference}' belongs to a payout or a sale. Fix it there instead of deleting its draft."
        ) from error


def reverse_entry(
    session: Session, user: User | None, entry: JournalEntry, reversal_date: date, *, at_show: bool = False
) -> JournalEntry:
    """Post the mirror image of a posted entry, dated ``reversal_date``, and link the two. ``at_show`` as in
    ``post_entry``."""
    _require_may_book(user, "reverse entries", at_show)
    if entry.status == EntryStatus.DRAFT:
        raise BookkeepingError(f"Entry {entry.id} is a draft: delete it instead of reversing it.")
    if entry.reversed_by_entry_id is not None:
        raise BookkeepingError(f"Entry {entry.id} is already reversed.")
    if entry.reverses_entry_id is not None:
        raise BookkeepingError(f"Entry {entry.id} is itself a reversal: make a new entry instead.")
    if entry.source == EntrySource.XERO_HISTORY:
        raise BookkeepingError(f"Entry {entry.id} is Xero history (read-only): fix it with a new entry instead.")
    reversal = create_draft(
        session,
        user,
        entry_date=reversal_date,
        reference=REVERSAL_REFERENCE_PREFIX + entry.reference,
        source=EntrySource.REVERSAL,
        channel=entry.channel,
        contact_id=entry.contact_id,
        lines=[
            LineInput(
                account_id=line.account_id,
                debit_cents=line.credit_cents,
                credit_cents=line.debit_cents,
                description=line.description,
                card_id=line.card_id,
                contact_id=line.contact_id,
            )
            for line in entry.lines
        ],
    )
    reversal.reverses_entry_id = entry.id
    _mark_posted(reversal, user)
    entry.reversed_by_entry_id = reversal.id
    session.flush()
    audit.log(session, user, "entry.reverse", "journal_entry", entry.id, f"reversed by entry {reversal.id}")
    return reversal


def _journal_lines(lines: Sequence[LineInput]) -> list[JournalLine]:
    return [
        JournalLine(
            account_id=line.account_id,
            debit_cents=line.debit_cents,
            credit_cents=line.credit_cents,
            description=line.description,
            card_id=line.card_id,
            contact_id=line.contact_id,
            is_grading=line.is_grading,
        )
        for line in lines
    ]


def _mark_posted(entry: JournalEntry, user: User | None) -> None:
    entry.status = EntryStatus.POSTED
    entry.posted_by_id = user.id if user else None
    entry.posted_at = datetime.now(UTC)


def _check_lines(session: Session, lines: Sequence[LineInput]) -> None:
    if len(lines) < MIN_LINES_PER_ENTRY:
        raise BookkeepingError("An entry needs at least two lines.")
    for number, line in enumerate(lines, start=1):
        _check_line_amounts(number, line)
        account = session.get(Account, line.account_id)
        if account is None:
            raise BookkeepingError(f"Line {number}: account {line.account_id} does not exist.")
        if not account.active:
            raise BookkeepingError(f"Line {number}: account {account.code or account.name} is not in use.")
    _check_balanced(sum(line.debit_cents for line in lines), sum(line.credit_cents for line in lines))


def _check_line_amounts(number: int, line: LineInput) -> None:
    for amount in (line.debit_cents, line.credit_cents):
        if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
            raise BookkeepingError(f"Line {number}: amounts are whole cents, zero or more.")
    if (line.debit_cents > 0) == (line.credit_cents > 0):
        raise BookkeepingError(f"Line {number}: give a debit or a credit, not both and not neither.")


def _check_balanced(debit_total_cents: int, credit_total_cents: int) -> None:
    if debit_total_cents != credit_total_cents:
        raise BookkeepingError(
            f"Debits ({debit_total_cents} cents) do not equal credits ({credit_total_cents} cents). Nothing was saved."
        )
