"""The people with a board on Home: /api/team (#439)."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..services import team

router = APIRouter(prefix="/api/team", tags=["team"])


class MemberOut(BaseModel):
    """``id`` is what their to-dos and notes are saved under. Only who is ``active`` can be given a new one."""

    id: str
    name: str
    color: str
    active: bool


class TeamOut(BaseModel):
    """``colors`` are the ones to pick from."""

    members: list[MemberOut]
    colors: list[str]


class ColorIn(BaseModel):
    color: str


@router.get("")
def get_team(session: DbSession, _user: CurrentUser) -> TeamOut:
    return _team_out(session)


@router.put("/{person_id}/color")
def change_color(person_id: str, body: ColorIn, session: DbSession, user: CurrentUser) -> TeamOut:
    team.change_color(session, user, person_id, body.color)
    session.commit()
    return _team_out(session)


def _team_out(session: DbSession) -> TeamOut:
    return TeamOut(members=[MemberOut(**vars(member)) for member in team.members(session)], colors=list(team.COLORS))
