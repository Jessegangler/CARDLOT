"""The people who use CARDLOT: /api/users/... (Settings › Account; roles and notification settings follow, #146)."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..services import auth
from .auth import UserOut

router = APIRouter(prefix="/api/users", tags=["users"])


class MeIn(BaseModel):
    display_name: str


@router.patch("/me")
def update_me(body: MeIn, user: CurrentUser, session: DbSession) -> UserOut:
    """Settings › Account: change the name the app shows for you."""
    auth.rename(session, user, body.display_name)
    session.commit()
    return UserOut.of(user)
