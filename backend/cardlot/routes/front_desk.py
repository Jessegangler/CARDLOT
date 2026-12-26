"""What the front desk of a server asks of a business (#443). Only there on a server with a front desk, which lets no
request from outside through to these: they aren't under /api, and only the desk itself sends the header."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from ..db import start_transaction
from ..deps import DbSession, is_online
from ..errors import PermissionDenied
from ..front_desk.headers import FROM_DESK
from ..services import business, desk_people, invitations, new_business, second_step
from .auth import InvitationIn, InvitationPageOut, SignedInOut, read_invitation


def from_the_desk(request: Request) -> None:
    if FROM_DESK not in request.headers:
        raise PermissionDenied("Only the front desk asks this.")


router = APIRouter(dependencies=[Depends(from_the_desk)], include_in_schema=False)


class FirstOwnerIn(BaseModel):
    business_name: str
    username: str
    display_name: str = ""
    desk_key: str
    email: str


class LetInIn(BaseModel):
    username: str
    desk_key: str
    email: str


class EnterIn(BaseModel):
    desk_key: str
    email: str


class EnteredOut(BaseModel):
    """``name`` is the business's, in case it changed."""

    user: SignedInOut
    name: str
    needs_second_step: bool


class JoinIn(BaseModel):
    token: str
    username: str
    desk_key: str


@router.post("/first-owner")
def first_owner(body: FirstOwnerIn, session: DbSession) -> dict[str, bool]:
    start_transaction(session)
    new_business.first_owner(session, **body.model_dump())
    session.commit()
    return {"made": True}


@router.post("/let-in")
def let_in(body: LetInIn, session: DbSession) -> dict[str, bool]:
    start_transaction(session)
    desk_people.let_in(session, **body.model_dump())
    session.commit()
    return {"let_in": True}


@router.post("/enter")
def enter(body: EnterIn, request: Request, session: DbSession) -> EnteredOut:
    user = desk_people.enter(session, body.desk_key, body.email)
    session.commit()
    profile = business.profile(session)
    return EnteredOut(
        user=SignedInOut.for_browser(request, user),
        name=profile.display_name or profile.legal_name,
        needs_second_step=is_online(request) and second_step.is_required(user),
    )


@router.post("/invitation")
def invitation(body: InvitationIn, session: DbSession) -> InvitationPageOut:
    return read_invitation(body, session)


@router.post("/join")
def join(body: JoinIn, session: DbSession) -> dict[str, str]:
    user = invitations.accept_at_desk(session, body.token, body.username, body.desk_key)
    session.commit()
    return {"username": user.username}
