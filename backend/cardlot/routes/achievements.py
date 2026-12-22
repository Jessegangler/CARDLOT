"""Achievements (#202, part 5): /api/achievements. Shared by the business; the accountant only reads."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import Achievement
from ..services import achievements

router = APIRouter(prefix="/api/achievements", tags=["achievements"])


class AchievementIn(BaseModel):
    name: str = Field(max_length=80)
    step: str
    target: int
    per: str


class AchievementOut(AchievementIn):
    id: int
    step_words: str

    @classmethod
    def of(cls, found: Achievement) -> AchievementOut:
        return cls(
            id=found.id,
            name=found.name,
            step=found.step,
            target=found.target,
            per=found.per,
            step_words=achievements.STEPS.get(found.step, found.step),
        )


class ProgressOut(BaseModel):
    achievement_id: int
    name: str
    username: str
    done: int
    target: int
    period: str


@router.get("")
def list_achievements(session: DbSession, _user: CurrentUser) -> list[AchievementOut]:
    return [AchievementOut.of(found) for found in achievements.achievements(session)]


@router.get("/steps")
def steps(_user: CurrentUser) -> dict[str, str]:
    """The steps that can be counted, one History row each, with their words."""
    return achievements.STEPS


@router.get("/progress")
def progress(session: DbSession, _user: CurrentUser) -> list[ProgressOut]:
    """Each partner's count toward each achievement this day, week or month."""
    return [ProgressOut(**vars(each)) for each in achievements.progress(session, date.today())]


@router.post("", status_code=201)
def add_achievement(body: AchievementIn, session: DbSession, user: CurrentUser) -> AchievementOut:
    found = achievements.add(session, user, body.name, body.step, body.target, body.per)
    session.commit()
    return AchievementOut.of(found)


@router.delete("/{achievement_id}")
def remove_achievement(achievement_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    achievements.remove(session, user, achievement_id)
    session.commit()
    return {"removed": True}
