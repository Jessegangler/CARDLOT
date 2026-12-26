"""GET /api/bookkeeping/setup: how much of each kind of data is in the app, for the Imports and exports screen,
which shows each go-live step as done or still to do (docs/GO_LIVE.md, step 4)."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from ..deps import CurrentUser, DbSession
from ..models import Account, Card, EntrySource, FeedLine, JournalEntry

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping"])


class SetupStatusOut(BaseModel):
    accounts: int
    xero_history_entries: int
    quickbooks_history_entries: int
    cards: int
    statement_lines: int


@router.get("/setup")
def setup_status(session: DbSession, _user: CurrentUser) -> SetupStatusOut:
    def count(query) -> int:
        return session.scalar(select(func.count()).select_from(query.subquery())) or 0

    def history(source: EntrySource) -> int:
        return count(select(JournalEntry.id).where(JournalEntry.source == source))

    return SetupStatusOut(
        accounts=count(select(Account.id)),
        xero_history_entries=history(EntrySource.XERO_HISTORY),
        quickbooks_history_entries=history(EntrySource.QUICKBOOKS_HISTORY),
        cards=count(select(Card.id)),
        statement_lines=count(select(FeedLine.id)),
    )
