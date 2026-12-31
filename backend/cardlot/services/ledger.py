"""The double-entry ledger: make drafts, post them, reverse them (flowchart B0).

Rules enforced here, not in the API or the screens:
* an entry whose debits do not equal its credits is never saved;
* only the approver (Jesse) posts and reverses;
* a posted entry is never edited or deleted: fixing it means a reversal plus a new entry;
* every change writes the audit log.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import (
    HISTORY_SOURCES,
    Account,
    Channel,
    Document,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    PeriodLock,
    Receipt,
    User,
)
from ..money import dollars
from ..permissions import Permission, require

MIN_LINES_PER_ENTRY = 2
REVERSAL_REFERENCE_PREFIX = "Reversal of "
# The jobs that make drafts, and so may correct or drop one. The caller has checked that it is a draft of that job.
DRAFTING = (
    Permission.KEEP_BOOKS,
    Permission.POST,
    Permission.SELL,
    Permission.REFUND,
    Permission.BUY,
    Permission.BULK_CHANGE,
)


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
    tax_state: str | None = None  # sales tax: the state it is for
    taxable_cents: int | None = None  # sales tax in a trade: what it was worked out on


def month_key(day: date) -> str:
    return f"{day:%Y-%m}"


def require_open_period(session: Session, day: date) -> None:
    """B8 A: a locked month cannot change. Only Jesse can unlock it, with a reason."""
    if session.scalars(select(PeriodLock).where(PeriodLock.month == month_key(day))).first():
        raise BookkeepingError(
            f"{day:%B %Y} is locked, so nothing was saved. Pick a day in an open month, or ask the approver to unlock "
            "it."
        )


def starting_entry(session: Session) -> JournalEntry | None:
    """The starting balances (#589), or None while there are none or once they are undone."""
    return session.scalars(
        select(JournalEntry).where(
            JournalEntry.source == EntrySource.OPENING, JournalEntry.reversed_by_entry_id.is_(None)
        )
    ).first()


def require_after_start(session: Session, day: date, source: EntrySource) -> None:
    """What happened before the books started is in the starting balances already, so it would count twice. The
    approver can still put them right with a manual journal, and split last year's profit on that year's last day."""
    if source in (EntrySource.MANUAL, EntrySource.REVERSAL):
        return
    entry = starting_entry(session)
    if entry is None or day > entry.entry_date or (day == entry.entry_date and source == EntrySource.PARTNER):
        return
    raise BookkeepingError(
        f"The books start after {entry.entry_date:%B} {entry.entry_date.day}, {entry.entry_date.year}. What happened "
        "up to that day is in the starting balances already, so it can't be booked again."
    )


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
    require_after_start(session, entry_date, source)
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
    require(user, "change drafts", *DRAFTING)
    if entry.status != EntryStatus.DRAFT:
        raise BookkeepingError(
            f"'{entry.reference}' is {entry.status.value} already, and only a draft can be changed. Nothing was saved."
        )
    if not reference.strip():
        raise BookkeepingError("Every entry needs a reference.")
    require_open_period(session, entry.entry_date)
    require_open_period(session, entry_date)
    require_after_start(session, entry_date, entry.source)
    _check_lines(session, lines)
    entry.entry_date = entry_date
    entry.reference = reference.strip()
    entry.lines = _journal_lines(_with_tax_details(entry, lines))
    session.flush()
    audit.log(session, user, "entry.update", "journal_entry", entry.id, entry.reference)
    return entry


def _with_tax_details(entry: JournalEntry, lines: Sequence[LineInput]) -> list[LineInput]:
    """The bookkeeping screen sends a draft's lines without the state of their sales tax, so those keep the one they
    had. The taxed amount only holds while the tax does."""
    before = {line.account_id: line for line in entry.lines if line.tax_state is not None}
    kept = []
    for line in lines:
        old = before.get(line.account_id)
        if old is not None and line.tax_state is None:
            same = (line.debit_cents, line.credit_cents) == (old.debit_cents, old.credit_cents)
            line = replace(line, tax_state=old.tax_state, taxable_cents=old.taxable_cents if same else None)
        kept.append(line)
    return kept


def _require_may_book(user: User | None, action: str, at_show: bool) -> None:
    """The approver books. A card show is booked by anyone who keeps the books: they check all of it and say OK
    (show_booking.py, #273)."""
    require(user, action, Permission.KEEP_BOOKS if at_show else Permission.POST)


def post_entry(session: Session, user: User | None, entry: JournalEntry, *, at_show: bool = False) -> JournalEntry:
    """Move a Draft into the books. ``at_show``: only for the entries of a card show itself."""
    _require_may_book(user, "post entries", at_show)
    if entry.status != EntryStatus.DRAFT:
        raise BookkeepingError(f"'{entry.reference}' is {entry.status.value} already, so it wasn't posted again.")
    _check_balanced(entry.debit_total_cents, entry.credit_total_cents)
    require_open_period(session, entry.entry_date)
    _mark_posted(entry, user)
    audit.log(session, user, "entry.post", "journal_entry", entry.id, entry.reference)
    return entry


def delete_draft(session: Session, user: User | None, entry: JournalEntry) -> None:
    """Throw away a draft that was never posted. Posted entries can only be reversed."""
    require(user, "delete drafts", *DRAFTING)
    require_open_period(session, entry.entry_date)
    if entry.status != EntryStatus.DRAFT:
        raise BookkeepingError(
            f"'{entry.reference}' is {entry.status.value}, so it can't be deleted. Reverse it instead."
        )
    audit.log(session, user, "entry.delete_draft", "journal_entry", entry.id, entry.reference)
    session.execute(delete(Receipt).where(Receipt.entry_id == entry.id))
    # SQLite gives a deleted entry's number to the next one, which would then count as what the renewal cost.
    session.execute(update(Document).where(Document.cost_entry_id == entry.id).values(cost_entry_id=None))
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
        raise BookkeepingError(f"'{entry.reference}' is a draft. Delete it instead of reversing it.")
    if entry.reversed_by_entry_id is not None:
        raise BookkeepingError(f"'{entry.reference}' is reversed already. Nothing was changed.")
    if entry.reverses_entry_id is not None:
        raise BookkeepingError(
            f"'{entry.reference}' is itself a reversal, so it can't be reversed. Make a new entry instead."
        )
    if entry.source in HISTORY_SOURCES:
        raise BookkeepingError(
            f"'{entry.reference}' came over from another program, so it can't be changed. Make a new entry instead."
        )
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
                tax_state=line.tax_state,
                taxable_cents=line.taxable_cents,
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
            tax_state=line.tax_state,
            taxable_cents=line.taxable_cents,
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
            raise BookkeepingError(
                f"Line {number}: this account isn't in the chart of accounts any more. Nothing was saved."
            )
        if not account.active:
            raise BookkeepingError(f"Line {number}: account {account.code or account.name} is not in use.")
    _check_balanced(sum(line.debit_cents for line in lines), sum(line.credit_cents for line in lines))


def _check_line_amounts(number: int, line: LineInput) -> None:
    for amount in (line.debit_cents, line.credit_cents):
        if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
            raise BookkeepingError(f"Line {number}: amounts are whole cents, zero or more.")
    if (line.debit_cents > 0) == (line.credit_cents > 0):
        raise BookkeepingError(f"Line {number}: fill in a debit or a credit, not both.")


def _check_balanced(debit_total_cents: int, credit_total_cents: int) -> None:
    if debit_total_cents != credit_total_cents:
        raise BookkeepingError(
            f"The two sides differ: {dollars(debit_total_cents)} debit and {dollars(credit_total_cents)} credit. "
            "Nothing was saved."
        )
