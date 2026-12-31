"""Ledger endpoints: /api/bookkeeping/entries (flowchart B0). Accounts are in routes/accounts.py.

Money fields are whole cents and end in ``_cents``.
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import Row, func, select

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import EntryStatus, JournalEntry, JournalLine
from ..services import entry_undo, ledger, manual_journals

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping"])


class LineIn(BaseModel):
    account_id: int
    debit_cents: int = 0
    credit_cents: int = 0
    description: str = ""
    card_id: int | None = None
    contact_id: int | None = None


class LineOut(LineIn):
    id: int
    account_code: str | None
    account_name: str
    tax_rate: str


class ManualEntryIn(BaseModel):
    entry_date: date
    reference: str
    lines: list[LineIn]
    post_now: bool = False


class EntrySummaryOut(BaseModel):
    id: int
    entry_date: date
    reference: str
    source: str
    channel: str
    status: str
    total_cents: int
    reverses_entry_id: int | None
    reversed_by_entry_id: int | None


class EntryOut(EntrySummaryOut):
    lines: list[LineOut]


class ReverseIn(BaseModel):
    reversal_date: date


@router.get("/entries")
def list_entries(
    session: DbSession,
    _user: CurrentUser,
    status: EntryStatus | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[EntrySummaryOut]:
    total = (
        select(func.coalesce(func.sum(JournalLine.debit_cents), 0))
        .where(JournalLine.entry_id == JournalEntry.id)
        .scalar_subquery()
    )
    query = select(JournalEntry, total).order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
    if status is not None:
        query = query.where(JournalEntry.status == status)
    if date_from is not None:
        query = query.where(JournalEntry.entry_date >= date_from)
    if date_to is not None:
        query = query.where(JournalEntry.entry_date <= date_to)
    return [entry_summary(entry, total_cents) for entry, total_cents in session.execute(query)]


@router.get("/entries/{entry_id}")
def get_entry(entry_id: int, session: DbSession, _user: CurrentUser) -> EntryOut:
    return entry_detail(load_entry(session, entry_id))


@router.post("/entries")
def create_manual_entry(body: ManualEntryIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """A manual journal, saved as Draft or posted at once."""
    entry = manual_journals.create_journal(session, user, **_manual_fields(body))
    session.commit()
    return entry_detail(entry)


@router.put("/entries/{entry_id}")
def edit_manual_entry(entry_id: int, body: ManualEntryIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """Returns the journal that holds the changes: a new entry when the old one was already posted."""
    entry = manual_journals.edit_journal(session, user, load_entry(session, entry_id), **_manual_fields(body))
    session.commit()
    return entry_detail(entry)


@router.post("/entries/{entry_id}/post")
def post_entry(entry_id: int, session: DbSession, user: CurrentUser) -> EntryOut:
    entry = manual_journals.post_entry(session, user, load_entry(session, entry_id))
    session.commit()
    return entry_detail(entry)


@router.post("/entries/{entry_id}/reverse")
def reverse_entry(entry_id: int, body: ReverseIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """Returns the new reversal entry."""
    reversal = entry_undo.reverse_entry(session, user, load_entry(session, entry_id), body.reversal_date)
    session.commit()
    return entry_detail(reversal)


@router.delete("/entries/{entry_id}")
def delete_draft(entry_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    entry_undo.delete_draft(session, user, load_entry(session, entry_id))
    session.commit()
    return {"deleted": True}


def _manual_fields(body: ManualEntryIn) -> dict[str, object]:
    return {
        **body.model_dump(exclude={"lines"}),
        "lines": [ledger.LineInput(**line.model_dump()) for line in body.lines],
    }


def load_entry(session: DbSession, entry_id: int) -> JournalEntry:
    entry = session.get(JournalEntry, entry_id)
    if entry is None:
        raise NotFound("This entry isn't in the books any more. Nothing was changed. Load this page again.")
    return entry


def entry_summary(entry: JournalEntry, total_cents: int) -> EntrySummaryOut:
    return EntrySummaryOut(
        id=entry.id,
        entry_date=entry.entry_date,
        reference=entry.reference,
        source=entry.source.value,
        channel=entry.channel.value,
        status=entry.status.value,
        total_cents=total_cents,
        reverses_entry_id=entry.reverses_entry_id,
        reversed_by_entry_id=entry.reversed_by_entry_id,
    )


def entry_detail(entry: JournalEntry) -> EntryOut:
    return EntryOut(
        **entry_summary(entry, entry.debit_total_cents).model_dump(), lines=[line_out(line) for line in entry.lines]
    )


def line_out_of_row(line: Row) -> LineOut:
    """One of ``ledger_reports.lines_by_entry``."""
    return LineOut.model_validate(line._asdict())


def line_out(line: JournalLine) -> LineOut:
    return LineOut(
        id=line.id,
        account_id=line.account_id,
        account_code=line.account.code,
        account_name=line.account.name,
        tax_rate=line.account.tax_rate,
        debit_cents=line.debit_cents,
        credit_cents=line.credit_cents,
        description=line.description,
        card_id=line.card_id,
        contact_id=line.contact_id,
    )
