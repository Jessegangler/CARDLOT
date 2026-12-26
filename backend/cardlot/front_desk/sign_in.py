"""Signing in at the front desk (#443): /api/auth/... and /api/businesses. The rest of /api/auth, such as changing a
password, works here as it does on a PC (routes/auth.py)."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import audit
from ..deps import (
    ACCOUNT_HEADER,
    CurrentUser,
    DbSession,
    SessionToken,
    password_typed_lately,
    session_token,
)
from ..errors import (
    BookkeepingError,
    NotFound,
    PasswordNeeded,
    PermissionDenied,
    SomeoneElseNow,
)
from ..models import User
from ..permissions import ROUTE_PERMISSIONS, Permission
from ..routes import auth as pc_auth
from ..routes.auth import AcceptIn, EmailIn, InvitationIn, InvitationPageOut, SignedInOut, SignInRequest
from ..services import auth, password_links, second_step
from ..services.invitations import GONE
from . import accounts
from .businesses import Business, Businesses, Server
from .new_business import NewBusiness, make

NEW_EMAIL_SUBJECT = "Your new email address for CARDLOT"
NEW_EMAIL_MAIL = """You asked to sign in to CARDLOT with this address. Open this within an hour:
{link}

Wasn't it you? Then do nothing.
"""


def same_person(request: Request, session: DbSession) -> None:
    """As deps.check_account: a tab from before someone else signed in changes nothing of theirs."""
    route = request.scope["route"]
    opened_as = request.headers.get(ACCOUNT_HEADER)
    if opened_as is None or ROUTE_PERMISSIONS.get((request.method, route.path)) is Permission.OPEN:
        return
    token = session_token(request)
    auth.user_for_token(session, token)
    picked = accounts.picked(session, token)
    if picked is not None and picked.account != opened_as:
        raise SomeoneElseNow("Someone else signed in here meanwhile, so nothing was done. Load this page again.")


router = APIRouter()


class DeskSignInOut(BaseModel):
    """``pick_business``: they are signed in, but it isn't clear yet to which business."""

    user: SignedInOut | None = None
    code_needed: bool = False
    second_step_missing: bool = False
    pick_business: bool = False


class BusinessOut(BaseModel):
    number: int
    name: str


class BusinessesOut(BaseModel):
    """``may_make``: they may add a business to this server. ``to_help``: they are support, and these let them look."""

    businesses: list[BusinessOut]
    to_help: list[BusinessOut]
    may_make: bool


class NumberIn(BaseModel):
    number: int


class NewBusinessIn(BaseModel):
    name: str
    owner_email: str
    owner_username: str
    owner_name: str = ""


class NewBusinessOut(BaseModel):
    """``link``: for the owner to get in, only when CARDLOT couldn't email it. It is shown only now."""

    business: BusinessOut
    link: str | None


class DeskInvitationOut(InvitationPageOut):
    """``has_login``: they sign in here already, so they join with the password they have.
    ``username``: at the business, when it is there already."""

    has_login: bool
    username: str | None = None


class DeskAcceptIn(AcceptIn):
    """``username`` counts only for an invitation. ``code``: the second step, for who has one."""

    code: str = ""


class AcceptedOut(BaseModel):
    username: str = ""
    code_needed: bool = False


def _by_email(body: SignInRequest) -> SignInRequest:
    return body.model_copy(update={"username": body.username.strip().lower()})


@router.post("/api/auth/sign-in")
def sign_in(
    body: SignInRequest, request: Request, response: Response, session: DbSession, afterwards: BackgroundTasks
) -> DeskSignInOut:
    """With the email address. Who works at one business goes straight in."""
    person = pc_auth.check_person(_by_email(body), request, session, afterwards)
    if person is None:
        return DeskSignInOut(code_needed=True)
    token = pc_auth.open_session(person, request, response, session, afterwards)
    mine = _open_businesses(request, session, person)
    if len(mine) == 1:
        try:
            return _enter(request, session, person, token, mine[0].number)
        except BookkeepingError:
            session.rollback()  # the page to pick one says why
    return DeskSignInOut(pick_business=True)


@router.get("/api/businesses")
def my_businesses(request: Request, session: DbSession, person: CurrentUser) -> BusinessesOut:
    mine = _open_businesses(request, session, person)
    to_help = []
    if accounts.is_helper(session, person):
        lets_in = request.app.state.watch.lets_support_in
        to_help = [
            each for each in request.app.state.businesses.open_ones() if each not in mine and lets_in(each.number)
        ]
    return BusinessesOut(
        businesses=[BusinessOut(number=each.number, name=each.name) for each in mine],
        to_help=[BusinessOut(number=each.number, name=each.name) for each in to_help],
        may_make=accounts.is_operator(session, person),
    )


@router.post("/api/businesses/enter")
def enter(
    body: NumberIn, request: Request, session: DbSession, person: CurrentUser, token: SessionToken
) -> DeskSignInOut:
    return _enter(request, session, person, token, body.number)


@router.post("/api/businesses")
def make_business(body: NewBusinessIn, request: Request, session: DbSession, person: CurrentUser) -> NewBusinessOut:
    """A new business on this server, without anyone typing there."""
    if not accounts.is_operator(session, person):
        raise PermissionDenied("You can't make a business on this server.")
    if not second_step.is_on(session, person):
        raise PermissionDenied("Set up the second step first, under Settings › Account.")
    if not password_typed_lately(request, session):
        raise PasswordNeeded("Type your password again first.")
    session.rollback()  # nothing is held while it is made
    state = request.app.state
    new = NewBusiness(body.name, body.owner_email, body.owner_username, body.owner_name)
    made = make(state.session_factory, state.businesses, state.server, new, state.address, state.mailer)
    return NewBusinessOut(
        business=BusinessOut(number=made.business.number, name=made.business.name),
        link=None if made.emailed else made.link,
    )


@router.post("/api/auth/invitation")
def read_invitation(body: InvitationIn, request: Request, session: DbSession) -> DeskInvitationOut:
    return _page(request, session, body.token)[1]


def _page(request: Request, session: Session, token: str) -> tuple[accounts.LoginLink | None, DeskInvitationOut]:
    """What the link is for: a login that is there (``accounts.LoginLink``), or else a business's own invitation."""
    business = _business_of(request, token)
    link = accounts.login_link(session, token)
    if link is None:
        page = request.app.state.server.ask(business.number, "invitation", {"token": token})
    else:
        page = {
            "name": link.name,
            "email": link.email,
            "business": business.name,
            "role": "",
            "username": link.username,
        }
    return link, DeskInvitationOut(**page, has_login=accounts.find(session, page["email"]) is not None)


@router.post("/api/auth/accept-invitation")
def accept_invitation(
    body: DeskAcceptIn, request: Request, session: DbSession, afterwards: BackgroundTasks
) -> AcceptedOut:
    """Someone new gets a login here. Who has one shows it is theirs, with their password and second step."""
    server: Server = request.app.state.server
    number = _business_of(request, body.token).number
    link, page = _page(request, session, body.token)
    email = page.email
    person = accounts.find(session, email)
    is_new = person is None
    if is_new:
        auth.check_new_password(body.password, request.app.state.leaked_password_check)
        try:
            person = accounts.add_person(session, email, page.name, auth.hash_password(body.password))
        except IntegrityError as taken:  # the same link in two tabs
            session.rollback()
            raise BookkeepingError("This address got a login just now. Load this page again.") from taken
    else:
        signing_in = SignInRequest(username=person.username, password=body.password, code=body.code)
        if pc_auth.check_person(signing_in, request, session, afterwards) is None:
            return AcceptedOut(code_needed=True)
    before = next(
        (each.desk_key for each in accounts.memberships(session, person) if each.business_number == number), None
    )
    desk_key = accounts.new_key()
    accounts.add_membership(session, person, number, desk_key)
    if link is not None:
        accounts.use_up(session, link)
    session.commit()  # first here: a key that the business doesn't know opens nothing
    try:
        if link is None:
            server.ask(number, "join", {"token": body.token, "username": body.username, "desk_key": desk_key})
        else:
            server.ask(number, "let-in", {"username": link.username, "desk_key": desk_key, "email": email})
    except BookkeepingError:
        _undo_joining(session, person, number, before, is_new)
        if link is not None:
            accounts.put_back(session, link)  # so they can try again
        session.commit()
        raise
    return AcceptedOut(username=email)


def _undo_joining(session: Session, person: User, number: int, before: str | None, is_new: bool) -> None:
    accounts.leave(session, person.id, number)
    if before is not None:
        accounts.add_membership(session, person, number, before)
    if is_new:
        accounts.forget_person(session, person)


@router.put("/api/auth/email")
def save_my_email(
    body: EmailIn, request: Request, person: CurrentUser, session: DbSession, afterwards: BackgroundTasks
) -> dict[str, str]:
    """They sign in with it, so it can't be left empty. Once email is set up it changes when they open the link that is
    sent there: a typing mistake would lock them out. The businesses hear of it when they next come in."""
    if not body.email.strip():
        raise BookkeepingError("You sign in with your email address, so there has to be one.")
    state = request.app.state
    if state.mailer is not None:
        pc_auth.ask_password(request, session, person, body.current_password)
        email = password_links.clean_email(body.email)
        text = NEW_EMAIL_MAIL.format(link=accounts.ask_new_email(session, person, email, state.address))
        session.commit()
        if not state.mailer.send_or_log(email, NEW_EMAIL_SUBJECT, text):
            raise BookkeepingError("The email couldn't be sent, so your address stays as it was. Try again later.")
        return {"email": person.email, "sent_to": email}
    saved = pc_auth.save_my_email(body, request, person, session, afterwards)
    person.username = person.email
    session.commit()
    return saved


class ConfirmEmailIn(BaseModel):
    token: str


@router.post("/api/auth/confirm-email")
def confirm_email(
    body: ConfirmEmailIn, request: Request, session: DbSession, afterwards: BackgroundTasks
) -> dict[str, str]:
    """The page behind the link. The address from before hears of it."""
    person, before = accounts.confirm_new_email(session, body.token)
    session.commit()
    pc_auth.tell(request, afterwards, before, person, "The email address was changed")
    return {"email": person.email}


def _open_businesses(request: Request, session: Session, person: User) -> list[Business]:
    mine = {each.business_number for each in accounts.memberships(session, person)}
    businesses: Businesses = request.app.state.businesses
    return [each for each in businesses.open_ones() if each.number in mine]


def _enter(request: Request, session: Session, person: User, token: str, number: int) -> DeskSignInOut:
    membership = session.get(accounts.Membership, (person.id, number))
    if membership is None and accounts.is_helper(session, person):
        return _enter_as_support(request, session, person, token, number)
    if membership is None or number not in {each.number for each in _open_businesses(request, session, person)}:
        raise NotFound("You don't work at that business.")
    details = {"desk_key": membership.desk_key, "email": person.email}
    session.commit()  # nothing is held while the business answers
    entered = request.app.state.server.ask(number, "enter", details)
    membership.needs_second_step = entered["needs_second_step"]
    accounts.pick(session, token, number, entered["user"]["account"])
    session.commit()
    if entered["name"]:
        request.app.state.businesses.rename(number, entered["name"])
    missing = entered["needs_second_step"] and not second_step.is_on(session, person)
    return DeskSignInOut(user=SignedInOut(**entered["user"]), second_step_missing=missing)


def _enter_as_support(request: Request, session: Session, person: User, token: str, number: int) -> DeskSignInOut:
    """The business lets them in only while its owner allows it, and keeps who it was in its own History."""
    if not second_step.is_on(session, person):
        raise PermissionDenied("Set up the second step first, under Settings › Account.")
    if number not in {each.number for each in request.app.state.businesses.open_ones()}:
        raise NotFound("There is no such business.")
    session.commit()  # nothing is held while the business answers
    details = {"name": person.display_name or "someone"}
    entered = request.app.state.server.ask(number, "enter-as-support", details)
    accounts.pick(session, token, number, entered["user"]["account"])
    audit.log(session, person, "helper.enter", "business", number, str(number))
    session.commit()
    return DeskSignInOut(user=SignedInOut(**entered["user"]))


def _business_of(request: Request, invitation: str) -> Business:
    """The link says which business to ask. Only that business can say whether it is right."""
    number, dash, _ = invitation.partition("-")
    if dash and number.isascii() and number.isdigit():
        for business in request.app.state.businesses.open_ones():
            if str(business.number) == number:
                return business
    raise BookkeepingError(GONE)


# The rest is as on a PC. The ones above come first, so they answer instead.
router.include_router(pc_auth.router, dependencies=[Depends(same_person)])
