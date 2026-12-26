"""Every past entry from QuickBooks' Journal report, as locked history like Xero's (#432, part 3).

The report has the name of each account but not always its kind, so the person first says where each one goes: an
account of the chart, or a new one. Nothing is booked twice: a file is refused when its dates meet history that is in.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..errors import ImportRefused
from ..imports import quickbooks_journal
from ..imports.balance_list import BalanceRow
from ..imports.quickbooks_journal import QuickBooksEntry, QuickBooksJournal
from ..models import HISTORY_SOURCES, EntrySource, EntryStatus, JournalEntry, JournalLine, User
from ..permissions import Permission, require
from . import ledger, uploads
from .starting_balances import StartLine, Suggestion, account_id_for, suggest

NOTHING_IMPORTED = "Nothing was imported."


@dataclass(frozen=True)
class Preview:
    journal: QuickBooksJournal
    accounts: list[Suggestion]


@dataclass(frozen=True)
class Imported:
    entries: int
    first_day: date
    last_day: date


def preview(session: Session, user: User | None, data: bytes, file_name: str) -> Preview:
    require(user, "import QuickBooks history", Permission.SET_UP_BOOKS)
    journal = _read(session, data, file_name)
    rows = [
        BalanceRow(each.row, each.number, each.name, each.type_name, each.amount_cents, side_known=True)
        for each in journal.accounts
    ]
    return Preview(journal, suggest(session, rows))


def save(
    session: Session,
    user: User | None,
    data: bytes,
    file_name: str,
    goes_to: Mapping[int, StartLine],
    files_dir: Path | None,
) -> Imported:
    """``goes_to``: for the ``row`` of each account in the preview, the account it is, or the new one to make."""
    require(user, "import QuickBooks history", Permission.SET_UP_BOOKS)
    start_transaction(session)  # from here nobody else can bring the same file in too
    journal = _read(session, data, file_name)
    undecided = [each.full_name for each in journal.accounts if each.row not in goes_to]
    if undecided:
        raise ImportRefused(f"Say where {', '.join(undecided[:5])} goes. {NOTHING_IMPORTED}")
    account_ids = {each.full_name: account_id_for(session, user, goes_to[each.row]) for each in journal.accounts}
    session.add_all(_entry(user, entry, account_ids) for entry in journal.entries)
    session.flush()
    what = f"{len(journal.entries)} entries, {journal.first_day} to {journal.last_day}"
    audit.log(session, user, "quickbooks.import", "journal_entry", "", what)
    uploads.keep_copy(data, uploads.stored_name_for(file_name), files_dir)
    return Imported(len(journal.entries), journal.first_day, journal.last_day)


def _read(session: Session, data: bytes, file_name: str) -> QuickBooksJournal:
    if ledger.starting_entry(session) is not None:
        raise ImportRefused(
            "The books already have their starting balances, and the history would count that money twice. Undo the "
            f"starting balances first. {NOTHING_IMPORTED}"
        )
    journal = quickbooks_journal.read(data, file_name)
    first, last = session.execute(
        select(func.min(JournalEntry.entry_date), func.max(JournalEntry.entry_date)).where(
            JournalEntry.source.in_(HISTORY_SOURCES)
        )
    ).one()
    if first is not None and journal.first_day <= last and journal.last_day >= first:
        raise ImportRefused(
            f"{file_name} has entries from {journal.first_day:%b %d, %Y} to {journal.last_day:%b %d, %Y}, but the "
            f"history from {first:%b %d, %Y} to {last:%b %d, %Y} is in already. {NOTHING_IMPORTED}"
        )
    return journal


def _entry(user: User, entry: QuickBooksEntry, account_ids: Mapping[str, int]) -> JournalEntry:
    title = " ".join(part for part in ("QuickBooks", entry.kind or "entry", entry.document) if part)
    return JournalEntry(
        entry_date=entry.day,
        reference=(f"{title}: {entry.name}" if entry.name else title)[: JournalEntry.reference.type.length],
        source=EntrySource.QUICKBOOKS_HISTORY,
        status=EntryStatus.LOCKED,
        created_by_id=user.id,
        posted_by_id=user.id,
        lines=[
            JournalLine(
                account_id=account_ids[line.account],
                debit_cents=line.debit_cents,
                credit_cents=line.credit_cents,
                description=line.memo[: JournalLine.description.type.length],
            )
            for line in entry.lines
        ],
    )
