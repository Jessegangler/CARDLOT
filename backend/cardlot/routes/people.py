"""Inviting people, switching them off, and handing over: /api/people/... (Settings › Users and roles, #581). Only for
who may add people. The invited person's side is in routes/auth.py."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, BackgroundTasks, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession, has_front_desk
from ..models import Invitation, Role, as_utc
from ..services import invitations, people
from .auth import UserOut

router = APIRouter(prefix="/api/people", tags=["people"])


class PersonOut(UserOut):
    switched_off: bool
    last_sign_in_at: datetime | None
    open_todos: int
    last_day: date | None  # the login stops by itself after it

    @classmethod
    def of(cls, person: people.Person) -> PersonOut:
        return cls(
            **UserOut.of(person.user).model_dump(),
            switched_off=person.user.switched_off_at is not None,
            last_sign_in_at=person.last_sign_in_at and as_utc(person.last_sign_in_at),
            open_todos=person.open_todos,
            last_day=person.user.last_day,
        )


class InvitationOut(BaseModel):
    """``works``: false when it is too old, or who sent it may not give this role any more. Send it again then."""

    id: int
    name: str
    email: str
    role: Role
    business_role: str | None
    works: bool
    works_until: datetime
    last_day: date | None  # of the login it makes

    @classmethod
    def of(cls, session: Session, invitation: Invitation) -> InvitationOut:
        return cls(
            id=invitation.id,
            name=invitation.name,
            email=invitation.email,
            role=invitation.role,
            business_role=invitation.business_role.name if invitation.business_role else None,
            works=invitations.still_works(session, invitation),
            works_until=as_utc(invitation.made_at) + invitations.WORKS_FOR,
            last_day=invitation.last_day,
        )


class PeopleOut(BaseModel):
    """``can_see_as``: "See as" works here (deps.see_as_session)."""

    people: list[PersonOut]
    invitations: list[InvitationOut]
    can_see_as: bool


class InviteIn(BaseModel):
    """A ready-made ``role`` or a ``business_role_id``."""

    name: str
    email: str
    role: Role | None = None
    business_role_id: int | None = None
    last_day: date | None = None


class LastDayIn(BaseModel):
    last_day: date | None


class SentOut(BaseModel):
    """``link``: only when CARDLOT couldn't email it, to give to that person. It is shown only now."""

    invitation: InvitationOut
    link: str | None


class SwitchOffIn(BaseModel):
    """``todos_to``: who gets their open to-dos. Without it they stay where they are."""

    todos_to: int | None = None


@router.get("")
def list_people(request: Request, session: DbSession, _user: CurrentUser) -> PeopleOut:
    return _people(request, session)


@router.post("/invitations", status_code=201)
def invite(body: InviteIn, request: Request, session: DbSession, user: CurrentUser) -> SentOut:
    state = request.app.state
    invitation, link = invitations.invite(
        session, user, **body.model_dump(), address=state.address, business_id=state.business_id
    )
    return _send(request, session, invitation, link)


@router.post("/invitations/{invitation_id}/send-again")
def send_again(invitation_id: int, request: Request, session: DbSession, user: CurrentUser) -> SentOut:
    state = request.app.state
    invitation, link = invitations.send_again(session, user, invitation_id, state.address, state.business_id)
    return _send(request, session, invitation, link)


@router.delete("/invitations/{invitation_id}")
def cancel_invitation(invitation_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    invitations.cancel(session, user, invitation_id)
    session.commit()
    return {"cancelled": True}


@router.post("/{user_id}/switch-off")
def switch_off(user_id: int, body: SwitchOffIn, request: Request, session: DbSession, user: CurrentUser) -> PeopleOut:
    todos_to = people.load(session, body.todos_to) if body.todos_to is not None else None
    people.switch_off(session, user, people.load(session, user_id), todos_to)
    session.commit()
    return _people(request, session)


@router.post("/{user_id}/switch-on")
def switch_on(user_id: int, request: Request, session: DbSession, user: CurrentUser) -> PeopleOut:
    people.switch_on(session, user, people.load(session, user_id))
    session.commit()
    return _people(request, session)


@router.put("/{user_id}/last-day")
def set_last_day(user_id: int, body: LastDayIn, request: Request, session: DbSession, user: CurrentUser) -> PeopleOut:
    people.set_last_day(session, user, people.load(session, user_id), body.last_day)
    session.commit()
    return _people(request, session)


@router.post("/{user_id}/hand-over")
def hand_over(
    user_id: int, request: Request, session: DbSession, user: CurrentUser, afterwards: BackgroundTasks
) -> dict[str, bool]:
    """Both hear of it by email, once email is set up."""
    person = people.load(session, user_id)
    people.hand_over(session, user, person)
    session.commit()
    mailer = request.app.state.mailer
    text = people.handed_over_text(user, person)
    for email in filter(None, (user.email, person.email)):
        if mailer is not None:
            afterwards.add_task(mailer.send_or_log, email, people.HANDED_OVER_SUBJECT, text)
    return {"handed_over": True}


def _people(request: Request, session: Session) -> PeopleOut:
    return PeopleOut(
        people=[PersonOut.of(person) for person in people.everyone(session)],
        invitations=[InvitationOut.of(session, invitation) for invitation in invitations.waiting(session)],
        can_see_as=not has_front_desk(request),
    )


def _send(request: Request, session: Session, invitation: Invitation, link: str) -> SentOut:
    """Saved first, so nobody else waits for the mail service."""
    text = invitations.mail_text(session, invitation, link)
    session.commit()
    mailer = request.app.state.mailer
    emailed = mailer is not None and mailer.send_or_log(invitation.email, invitations.SUBJECT, text)
    return SentOut(invitation=InvitationOut.of(session, invitation), link=None if emailed else link)
