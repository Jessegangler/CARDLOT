"""What we track (#202, part 4): what feeds the boxes on Home, and what can be changed there."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..services import week_reel

router = APIRouter(prefix="/api/what-we-track", tags=["what we track"])


class WeekReelIO(BaseModel):
    areas: list[str] = Field(default_factory=list, max_length=20)
    days: int = week_reel.DAYS


class WeekReelOut(WeekReelIO):
    choices: list[str]


@router.get("/week-reel")
def get_week_reel(session: DbSession, _user: CurrentUser) -> WeekReelOut:
    found = week_reel.setting(session)
    return WeekReelOut(areas=found.areas, days=found.days, choices=list(week_reel.AREAS))


@router.put("/week-reel")
def change_week_reel(body: WeekReelIO, session: DbSession, user: CurrentUser) -> WeekReelOut:
    found = week_reel.change(session, user, body.areas, body.days)
    session.commit()
    return WeekReelOut(areas=found.areas, days=found.days, choices=list(week_reel.AREAS))
