"""What is on Home (#439): /api/home for your own, and /api/home/roles for what the owner sets for each role."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..services import home_layout

router = APIRouter(prefix="/api/home", tags=["home"])

BoxName = Annotated[str, Field(max_length=20)]
BoxNames = Annotated[list[BoxName], Field(max_length=40)]


class Layout(BaseModel):
    """``hidden``: the boxes switched off. ``desktop`` and ``compact`` (phone and tablet): the order of the others.
    ``figures``: the ones added at the top. Empty lists are the way CARDLOT starts."""

    hidden: BoxNames = []
    desktop: BoxNames = []
    compact: BoxNames = []
    figures: BoxNames = []


class HomeOut(BaseModel):
    """``is_own``: they changed it themselves. ``is_locked``: the owner doesn't let their role change it."""

    layout: Layout
    is_own: bool
    is_locked: bool


class RoleHomeIn(BaseModel):
    layout: Layout
    is_locked: bool


class RoleHomeOut(RoleHomeIn):
    """``role``: a ready-made role, or the number of one of the business's own."""

    role: str


@router.get("")
def get_home(session: DbSession, user: CurrentUser) -> HomeOut:
    return HomeOut(**vars(home_layout.home_of(session, user)))


@router.put("")
def save_home(body: Layout, session: DbSession, user: CurrentUser) -> HomeOut:
    home_layout.save_own(session, user, body.model_dump())
    session.commit()
    return get_home(session, user)


@router.delete("")
def reset_home(session: DbSession, user: CurrentUser) -> HomeOut:
    """Back to what the owner set for the role, or else to the way CARDLOT starts."""
    home_layout.save_own(session, user, None)
    session.commit()
    return get_home(session, user)


@router.get("/roles")
def get_role_homes(session: DbSession, _user: CurrentUser) -> list[RoleHomeOut]:
    """Only the roles the owner set something for."""
    return [RoleHomeOut(role=key, **vars(each)) for key, each in home_layout.by_role(session).items()]


@router.put("/roles/{role_key}")
def save_role_home(role_key: str, body: RoleHomeIn, session: DbSession, user: CurrentUser) -> list[RoleHomeOut]:
    home = home_layout.RoleHome(body.layout.model_dump(), body.is_locked)
    home_layout.save_for_role(session, user, role_key, home)
    session.commit()
    return get_role_homes(session, user)


@router.delete("/roles/{role_key}")
def reset_role_home(role_key: str, session: DbSession, user: CurrentUser) -> list[RoleHomeOut]:
    home_layout.save_for_role(session, user, role_key, None)
    session.commit()
    return get_role_homes(session, user)
