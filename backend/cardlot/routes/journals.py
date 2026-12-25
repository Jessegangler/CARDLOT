"""Accounting > Manual journals: /api/bookkeeping/journals (services/manual_journals.py).

Writing and changing a journal, and posting, reversing or deleting one entry of any kind, are under
/api/bookkeeping/entries (routes/bookkeeping.py).
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import Row

from ..deps import CurrentUser, DbSession
from ..models import AuditLog
from ..services import ledger_reports, manual_journals, receipts
from .bookkeeping import LineOut, line_out_of_row, load_entry

router = APIRouter(prefix="/api/bookkeeping/journals", tags=["manual journals"])


class JournalOut(BaseModel):
    """``status`` is draft, posted or voided. ``source`` is "manual" for one that can be edited or voided."""

    id: int
    xero_journal_id: int | None
    narration: str
    entry_date: date
    status: str
    source: str
    total_cents: int
    files: int
    lines: list[LineOut]


class BulkIn(BaseModel):
    action: manual_journals.BulkAction
    entry_ids: list[int]


class HistoryOut(BaseModel):
    at: datetime
    username: str
    action: str
    detail: str


class JournalNoteIn(BaseModel):
    note: str = Field(max_length=2000)


@router.get("")
def list_journals(session: DbSession, _user: CurrentUser) -> list[JournalOut]:
    """Every journal, with its lines; the page sorts them into Xero's tabs."""
    file_counts = receipts.count_by_entry(session)
    lines = ledger_reports.lines_by_entry(session, manual_journals.ON_THE_PAGE)
    return [
        _journal_out(journal, file_counts.get(journal.entry.id, 0), lines[journal.entry.id])
        for journal in manual_journals.list_journals(session)
    ]


@router.post("/bulk")
def apply_to_all(body: BulkIn, session: DbSession, user: CurrentUser) -> dict[str, int]:
    """The buttons above the list, for the ticked journals: post, delete or void."""
    changed = manual_journals.apply_to_all(session, user, body.action, body.entry_ids)
    session.commit()
    return {"changed": changed}


@router.get("/{entry_id}/history")
def journal_history(entry_id: int, session: DbSession, _user: CurrentUser) -> list[HistoryOut]:
    load_entry(session, entry_id)
    return [_history_out(row) for row in manual_journals.history(session, entry_id)]


@router.post("/{entry_id}/notes", status_code=201)
def add_note(entry_id: int, body: JournalNoteIn, session: DbSession, user: CurrentUser) -> list[HistoryOut]:
    manual_journals.add_note(session, user, load_entry(session, entry_id), body.note)
    session.commit()
    return [_history_out(row) for row in manual_journals.history(session, entry_id)]


def _journal_out(journal: manual_journals.Journal, files: int, lines: Sequence[Row]) -> JournalOut:
    entry = journal.entry
    return JournalOut(
        id=entry.id,
        xero_journal_id=journal.xero_journal_id,
        narration=journal.narration,
        entry_date=entry.entry_date,
        status=journal.status.value,
        source=entry.source.value,
        total_cents=sum(line.debit_cents for line in lines),
        files=files,
        lines=[line_out_of_row(line) for line in lines],
    )


def _history_out(row: AuditLog) -> HistoryOut:
    return HistoryOut(at=row.at, username=row.username, action=row.action, detail=row.detail)
