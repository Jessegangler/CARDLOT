"""The jobs Sabo suggests for every card show (#517): /api/show-jobs. Everyone reads them; only the approver changes
them."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..services import show_jobs

router = APIRouter(prefix="/api/show-jobs", tags=["todos"])

MOST_DAYS = 30


class JobIn(BaseModel):
    id: int | None = None
    job: str = Field(max_length=120)
    owner: str = Field(default="", max_length=40)
    due_after: int = Field(default=0, ge=-MOST_DAYS, le=MOST_DAYS)
    needs: str = Field(default="", max_length=20)


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    job: str
    owner: str
    due_after: int
    needs: str


@router.get("")
def list_jobs(session: DbSession, _user: CurrentUser) -> list[JobOut]:
    return [JobOut.model_validate(each) for each in show_jobs.jobs(session)]


@router.put("")
def save_jobs(body: list[JobIn], session: DbSession, user: CurrentUser) -> list[JobOut]:
    saved = show_jobs.save(session, user, [show_jobs.JobInput(**each.model_dump()) for each in body])
    session.commit()
    return [JobOut.model_validate(each) for each in saved]
