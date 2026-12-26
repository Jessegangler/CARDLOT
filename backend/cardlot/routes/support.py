"""Letting CARDLOT support look inside for 24 hours, and the line on every page while it lasts (#445)."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession, has_front_desk
from ..errors import BookkeepingError
from ..models import User
from ..permissions import Permission, require
from ..services import support

router = APIRouter(prefix="/api/support", tags=["support"])


class SupportOut(BaseModel):
    """``can_be_let_in``: whoever runs CARDLOT here is someone else, so there is support to let in. On your own PC there
    isn't. ``is_support``: the one who asks is support."""

    can_be_let_in: bool
    until: datetime | None
    is_support: bool


def _now(request: Request, session: DbSession, user: User) -> SupportOut:
    here = has_front_desk(request)
    return SupportOut(
        can_be_let_in=here, until=support.until(session) if here else None, is_support=support.is_support(user)
    )


@router.get("")
def support_now(request: Request, session: DbSession, user: CurrentUser) -> SupportOut:
    return _now(request, session, user)


@router.post("")
def let_support_in(request: Request, session: DbSession, user: CurrentUser) -> SupportOut:
    require(user, "let support in", Permission.ACCOUNT)
    if not has_front_desk(request):
        raise BookkeepingError("This CARDLOT runs on your own computer, so there is no support to let in.")
    support.let_in(session, user)
    session.commit()
    return _now(request, session, user)


@router.delete("")
def stop_support(request: Request, session: DbSession, user: CurrentUser) -> SupportOut:
    require(user, "stop support", Permission.ACCOUNT)
    support.stop(session, user)
    session.commit()
    return _now(request, session, user)
