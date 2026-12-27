"""What the front desk of a server asks of a business (#443). Only there on a server with a front desk, which lets no
request from outside through to these: they aren't under /api, and only the desk itself sends the header."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..deps import DbSession, is_online
from ..ebay import EbayClient
from ..ebay_limits import Others
from ..ebay_notices import Notice
from ..errors import PermissionDenied
from ..front_desk.headers import FROM_DESK
from ..services import (
    account_closing,
    business,
    closed_ebay_accounts,
    desk_people,
    how_it_goes,
    invitations,
    new_business,
    second_step,
    support,
)
from ..troubles import Trouble
from .auth import InvitationIn, InvitationPageOut, SignedInOut, read_invitation


def from_the_desk(request: Request) -> None:
    if FROM_DESK not in request.headers:
        raise PermissionDenied("Only the front desk asks this.")


router = APIRouter(dependencies=[Depends(from_the_desk)], include_in_schema=False)


class FirstOwnerIn(BaseModel):
    business_name: str
    username: str
    display_name: str = ""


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


class OwnerIn(BaseModel):
    desk_key: str


class ClosingOut(BaseModel):
    """``owners``: the email addresses that hear of it."""

    delete_on: date
    owners: list[str]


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
def let_in(body: LetInIn, session: DbSession) -> dict[str, str]:
    start_transaction(session)
    user = desk_people.let_in(session, **body.model_dump())
    session.commit()
    return {"username": user.username}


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


class SupportIn(BaseModel):
    """``name``: who comes, for the business's own History."""

    name: str


@router.post("/enter-as-support")
def enter_as_support(body: SupportIn, request: Request, session: DbSession) -> EnteredOut:
    user = support.enter(session, body.name)
    session.commit()
    profile = business.profile(session)
    return EnteredOut(
        user=SignedInOut.for_browser(request, user),
        name=profile.display_name or profile.legal_name,
        needs_second_step=True,
    )


@router.post("/invitation")
def invitation(body: InvitationIn, session: DbSession) -> InvitationPageOut:
    return read_invitation(body, session)


@router.post("/join")
def join(body: JoinIn, session: DbSession) -> dict[str, str]:
    user = invitations.accept_at_desk(session, body.token, body.username, body.desk_key)
    session.commit()
    return {"username": user.username}


# eBay's rules for all businesses together (#444, front_desk/ebay_for_all.py)


class CallsIn(BaseModel):
    """What the others leave, and whether eBay is off here. ``taken`` and ``waiting_until`` are for each API."""

    businesses: int
    day: str
    taken: dict[str, int]
    waiting_until: dict[str, datetime]
    switched_off: bool


class CallsOut(BaseModel):
    day: str = ""
    used: dict[str, int] = {}
    waiting_until: dict[str, datetime] = {}


class SwitchIn(BaseModel):
    off: bool


class NoticeIn(BaseModel):
    id: int
    body: str
    signature: str


class NoticesIn(BaseModel):
    """``problem``: why the front desk couldn't pick them up."""

    notices: list[NoticeIn]
    problem: str = ""


@router.post("/ebay-calls")
def ebay_calls(body: CallsIn, request: Request, session: DbSession) -> CallsOut:
    ebay = request.app.state.ebay
    if ebay is None:
        return CallsOut()
    ebay.limits.hear(Others(body.businesses, body.day, body.taken), body.waiting_until)
    _switch(ebay, session, body.switched_off)
    day, used, waiting_until = ebay.limits.say()
    return CallsOut(day=day, used=used, waiting_until=waiting_until)


@router.post("/ebay-switch")
def ebay_switch(body: SwitchIn, request: Request, session: DbSession) -> dict[str, bool]:
    ebay = request.app.state.ebay
    if ebay is not None:
        _switch(ebay, session, body.off)
    return {"done": True}


def _switch(ebay: EbayClient, session: Session, off: bool) -> None:
    if ebay.limits.switched_off == off:
        return
    ebay.limits.switch(off)
    audit.log(session, None, "ebay.switched_off" if off else "ebay.switched_on", "ebay")
    session.commit()


@router.post("/ebay-notices")
def ebay_notices(body: NoticesIn, request: Request) -> dict[str, list[int]]:
    """Which ones this business is done with."""
    state = request.app.state
    if state.ebay is None:
        return {"done": []}
    page = closed_ebay_accounts.HandedOver([Notice(**vars(each)) for each in body.notices], body.problem)
    closed_ebay_accounts.look(state.session_factory, state.ebay, page, state.files_dir)
    return {"done": page.done}


@router.post("/close-account")
def close_account(body: OwnerIn, request: Request, session: DbSession) -> ClosingOut:
    start_transaction(session)
    delete_on = account_closing.close(session, body.desk_key, request.app.state.plaid)
    session.commit()
    return ClosingOut(delete_on=delete_on, owners=account_closing.owners_emails(session))


@router.post("/keep-account")
def keep_account(body: OwnerIn, session: DbSession) -> dict[str, list[str]]:
    start_transaction(session)
    account_closing.keep(session, body.desk_key)
    session.commit()
    return {"owners": account_closing.owners_emails(session)}


class HowItGoesOut(BaseModel):
    """For whoever keeps CARDLOT running (#445). Nothing about what the business sells, buys or earns belongs here."""

    last_used_at: datetime | None
    backed_up_at: datetime | None
    broken_connections: list[str]
    still_to_set_up: list[str]
    support_until: datetime | None
    errors: list[Trouble]
    slow: list[Trouble]


@router.post("/how-it-goes")
def how_does_it_go(request: Request, session: DbSession) -> HowItGoesOut:
    state = request.app.state
    return HowItGoesOut(
        **vars(how_it_goes.look(session, state.backups_dir)),
        errors=state.troubles.errors(),
        slow=state.troubles.slow_ones(),
    )
