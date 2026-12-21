"""Ledger endpoints: /api/bookkeeping/accounts and /api/bookkeeping/entries (flowchart B0, B9).

Money fields are whole cents and end in ``_cents``.
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Account, EntrySource, EntryStatus, JournalEntry
from ..services import ledger

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping"])


class AccountOut(BaseModel):
    id: int
    code: str | None
    name: str
    kind: str
    xero_type: str
    is_bank: bool
    active: bool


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


class ManualEntryIn(BaseModel):
    entry_date: date
    reference: str
    lines: list[LineIn]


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


@router.get("/accounts")
def list_accounts(session: DbSession, _user: CurrentUser) -> list[AccountOut]:
    accounts = session.scalars(select(Account).order_by(Account.code.is_(None).desc(), Account.code, Account.name))
    return [
        AccountOut(
            id=account.id,
            code=account.code,
            name=account.name,
            kind=account.kind.value,
            xero_type=account.xero_type,
            is_bank=account.is_bank,
            active=account.active,
        )
        for account in accounts
    ]


@router.get("/entries")
def list_entries(
    session: DbSession,
    _user: CurrentUser,
    status: EntryStatus | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[EntrySummaryOut]:
    query = select(JournalEntry).order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
    if status is not None:
        query = query.where(JournalEntry.status == status)
    if date_from is not None:
        query = query.where(JournalEntry.entry_date >= date_from)
    if date_to is not None:
        query = query.where(JournalEntry.entry_date <= date_to)
    return [_summary(entry) for entry in session.scalars(query)]


@router.get("/entries/{entry_id}")
def get_entry(entry_id: int, session: DbSession, _user: CurrentUser) -> EntryOut:
    return entry_detail(_load_entry(session, entry_id))


@router.post("/entries")
def create_manual_entry(body: ManualEntryIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """A manual journal, saved as Draft. B7 A2: manual journals are the approver's only."""
    ledger.require_approver(user, "make manual journals")
    entry = ledger.create_draft(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        source=EntrySource.MANUAL,
        lines=[ledger.LineInput(**line.model_dump()) for line in body.lines],
    )
    session.commit()
    return entry_detail(entry)


@router.post("/entries/{entry_id}/post")
def post_entry(entry_id: int, session: DbSession, user: CurrentUser) -> EntryOut:
    entry = ledger.post_entry(session, user, _load_entry(session, entry_id))
    session.commit()
    return entry_detail(entry)


@router.post("/entries/{entry_id}/reverse")
def reverse_entry(entry_id: int, body: ReverseIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """Returns the new reversal entry."""
    reversal = ledger.reverse_entry(session, user, _load_entry(session, entry_id), body.reversal_date)
    session.commit()
    return entry_detail(reversal)


@router.delete("/entries/{entry_id}")
def delete_draft(entry_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    ledger.delete_draft(session, user, _load_entry(session, entry_id))
    session.commit()
    return {"deleted": True}


def _load_entry(session: DbSession, entry_id: int) -> JournalEntry:
    entry = session.get(JournalEntry, entry_id)
    if entry is None:
        raise NotFound(f"Entry {entry_id} does not exist.")
    return entry


def _summary(entry: JournalEntry) -> EntrySummaryOut:
    return EntrySummaryOut(
        id=entry.id,
        entry_date=entry.entry_date,
        reference=entry.reference,
        source=entry.source.value,
        channel=entry.channel.value,
        status=entry.status.value,
        total_cents=entry.debit_total_cents,
        reverses_entry_id=entry.reverses_entry_id,
        reversed_by_entry_id=entry.reversed_by_entry_id,
    )


def entry_detail(entry: JournalEntry) -> EntryOut:
    lines = [
        LineOut(
            id=line.id,
            account_id=line.account_id,
            account_code=line.account.code,
            account_name=line.account.name,
            debit_cents=line.debit_cents,
            credit_cents=line.credit_cents,
            description=line.description,
            card_id=line.card_id,
            contact_id=line.contact_id,
        )
        for line in entry.lines
    ]
    return EntryOut(**_summary(entry).model_dump(), lines=lines)
