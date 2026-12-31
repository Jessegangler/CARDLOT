"""GET /api/audit-log: History, everything that was done in the app. Read only; see services/history.py."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, BaseModel

from ..deps import CurrentUser, DbSession
from ..permissions import Permission, may
from ..services import goals, history

router = APIRouter(prefix="/api/audit-log", tags=["history"])


class HistoryEventOut(BaseModel):
    id: int
    at: datetime
    who: str
    area: str
    text: str
    card_show_id: int | None
    recap: bool


class HistoryPageOut(BaseModel):
    events: list[HistoryEventOut]
    total: int
    area_counts: dict[str, int]
    people: list[str]


@router.get("")
def list_history(
    session: DbSession,
    user: CurrentUser,
    q: str = "",
    who: str = "",
    area: str = "",
    since: AwareDatetime | None = None,
    until: AwareDatetime | None = None,
    before: int | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
) -> HistoryPageOut:
    """Newest first. ``since`` is the first moment to show and ``until`` the first one not to. For the next page,
    send the last event's id as ``before``."""
    # The accountant opens only two document folders, and these lines name the papers in all of them.
    hidden_area = "" if may(user, Permission.DOCUMENTS) else history.DOCUMENTS
    hidden_goals = goals.names_hidden_from(session, user)
    wanted = history.HistoryFilter(q, who, area, since, until, hidden_area, hidden_goals)
    page = history.find(session, wanted, limit, before)
    return HistoryPageOut.model_validate(page, from_attributes=True)
