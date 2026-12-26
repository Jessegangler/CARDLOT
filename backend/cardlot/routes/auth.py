"""Sign in and out: /api/auth/..."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import (
    CurrentUser,
    DbSession,
    PersonSignedIn,
    SessionToken,
    account_of,
    device_of,
    forget_session,
    from_this_pc,
    has_front_desk,
    is_online,
    keep_device,
    keep_signed_in,
    second_step_missing,
)
from ..errors import BookkeepingError, NotFound
from ..front_desk.headers import MORE_BUSINESSES, YES
from ..models import User
from ..permissions import Permission, permissions_of
from ..services import auth, business, invitations, password_links, second_step, sign_in_tries
from ..services.browser_names import name_of

router = APIRouter(prefix="/api/auth", tags=["auth"])

PASSWORD_CHANGED = "The password was changed"
WASNT_YOU = """Was this you? Then there is nothing to do.

If not, someone else got in. Ask for a new password with "Forgot your password?" on the sign-in page, and tell whoever
set CARDLOT up."""


class SignInRequest(BaseModel):
    """``code``: the second step, for who has one. Left out the first time, because only the answer tells who does."""

    username: str
    password: str
    code: str = ""


class UserOut(BaseModel):
    """``picture_url``: their profile picture, for signed-in people only; it changes with each new picture. None
    means show the first letter. ``business_role`` is the name of the business's own role, for who has one."""

    id: int
    username: str
    display_name: str
    role: str
    business_role_id: int | None = None
    business_role: str | None = None
    picture_url: str | None = None

    @classmethod
    def of(cls, user: User) -> UserOut:
        picture_url = f"/api/users/{user.id}/picture?v={user.picture_name.split('.')[0]}" if user.picture_name else None
        return cls(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            role=user.role.value,
            business_role_id=user.business_role_id,
            business_role=user.business_role.name if user.business_role else None,
            picture_url=picture_url,
        )


class SignedInOut(UserOut):
    """``permissions``: what they may do, so the screens leave out the rest (#437). The server asks again each time.
    ``account``: see deps.account_of."""

    permissions: list[Permission]
    account: str

    @classmethod
    def for_browser(cls, request: Request, user: User) -> SignedInOut:
        account = account_of(request, user)
        return cls(**UserOut.of(user).model_dump(), permissions=sorted(permissions_of(user)), account=account)


class MeOut(SignedInOut):
    """``sign_in_on``: the CARDLOT_SIGN_IN setting. While it is off the browser signs itself in, so the app shows no
    Log out and no password form; both appear by themselves at go-live.
    ``second_step_missing``: they can do nothing until they set up the second step.
    ``more_businesses``: they can switch to another one on this server, or make one, so the menu offers it (#443).
    ``seen_by``: the name of who looks at CARDLOT as this person (services/see_as.py), or null."""

    sign_in_on: bool
    second_step_missing: bool
    more_businesses: bool
    seen_by: str | None = None


class SignInResponse(BaseModel):
    """The session itself is in a cookie (deps.keep_signed_in), so no script on a page ever sees it.
    ``code_needed``: the password is right, but nobody is signed in until it comes again with a code."""

    user: SignedInOut | None = None
    code_needed: bool = False
    second_step_missing: bool = False


def _address(request: Request) -> str:
    """Behind the hosted version's proxy, uvicorn puts the visitor's own address here, not the proxy's."""
    return request.client.host if request.client else ""


def signed_in_from(request: Request) -> auth.SignedInFrom:
    return auth.SignedInFrom(browser=name_of(request.headers.get("user-agent", "")), address=_address(request))


@router.post("/sign-in")
def sign_in(
    body: SignInRequest, request: Request, response: Response, session: DbSession, afterwards: BackgroundTasks
) -> SignInResponse:
    """Answers 429 when there were too many wrong passwords or codes, with how long to wait."""
    user = check_person(body, request, session, afterwards)
    if user is None:
        return SignInResponse(code_needed=True)
    open_session(user, request, response, session, afterwards)
    return SignInResponse(
        user=SignedInOut.for_browser(request, user), second_step_missing=second_step_missing(request, session, user)
    )


def check_person(body: SignInRequest, request: Request, session: Session, afterwards: BackgroundTasks) -> User | None:
    """The password and the second step. None: only the code is missing. Nobody is signed in yet."""
    attempt = sign_in_tries.start(session, body.username, _address(request))
    session.commit()
    user = auth.check_password(session, body.username, body.password)
    if second_step.is_on(session, user):
        if not body.code.strip():
            session.delete(attempt)  # neither wrong nor in yet
            session.commit()
            return None
        if second_step.check(session, request.app.state.second_step_key, user, body.code):
            tell(request, afterwards, user.email, user, "A recovery code was used")
    attempt.worked = True
    return user


def open_session(
    user: User, request: Request, response: Response, session: Session, afterwards: BackgroundTasks
) -> str:
    """Signs in who passed ``check_person``, and saves. Answers the token of the session."""
    came_from = signed_in_from(request)
    token = auth.begin(session, user, came_from)
    device, is_new = auth.remember_device(session, user, device_of(request))
    session.commit()
    if is_new:
        tell(request, afterwards, user.email, user, f"A sign-in from a new device ({came_from.browser})")
    keep_signed_in(request, response, token)
    keep_device(request, response, device)
    return token


@router.post("/auto-sign-in")
def auto_sign_in(request: Request, response: Response, session: DbSession) -> SignInResponse:
    """While sign-in is off (CARDLOT_SIGN_IN), sign this computer's browser in without a password.
    Answers 404 when sign-in is on or the request comes from another computer."""
    if request.app.state.sign_in_required or not from_this_pc(request):
        raise NotFound("Automatic sign-in is off.")
    token, user = auth.auto_sign_in(session, signed_in_from(request))
    session.commit()
    keep_signed_in(request, response, token)
    return SignInResponse(user=SignedInOut.for_browser(request, user))


@router.post("/sign-out")
def sign_out(request: Request, response: Response, session: DbSession, token: SessionToken) -> dict[str, bool]:
    auth.sign_out(session, token)
    session.commit()
    forget_session(request, response)
    return {"signed_out": True}


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


def tell(request: Request, afterwards: BackgroundTasks, to: str | None, user: User, what: str) -> None:
    """An email about a change to someone's login, in case it wasn't them (#438). Only once email is set up."""
    mailer = request.app.state.mailer
    if mailer is not None and to:
        text = f"{what} for your CARDLOT login, {user.username}.\n\n{WASNT_YOU}\n"
        afterwards.add_task(mailer.send_or_log, to, what, text)


def ask_password(request: Request, session: Session, user: User, password: str, code: str | None = None) -> None:
    """Before a change to a login. Wrong tries wait as at sign-in, so a browser left open can't be used to guess.
    ``code`` is given where someone with a second step has to show that too."""
    attempt = sign_in_tries.start(session, user.username, _address(request))
    session.commit()
    auth.check_current_password(user, password)
    if code is not None and second_step.is_on(session, user):
        second_step.check(session, request.app.state.second_step_key, user, code)
    attempt.worked = True
    session.commit()


class PasswordAgainIn(BaseModel):
    current_password: str


@router.post("/password-again")
def password_again(
    body: PasswordAgainIn, request: Request, user: CurrentUser, session: DbSession, token: SessionToken
) -> dict[str, bool]:
    """After a 428 (deps.ASKS_PASSWORD_AGAIN): the same thing sent again now goes through, for ten minutes."""
    ask_password(request, session, user, body.current_password)
    auth.password_typed(session, token)
    session.commit()
    return {"typed": True}


@router.post("/change-password")
def change_password(
    body: ChangePasswordRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
    token: SessionToken,
    afterwards: BackgroundTasks,
) -> dict[str, bool]:
    """Settings › Account. Needs the current password; signs out this person's other sessions."""
    ask_password(request, session, user, body.current_password)
    auth.change_password(
        session, user, body.current_password, body.new_password, token, request.app.state.leaked_password_check
    )
    session.commit()
    tell(request, afterwards, user.email, user, PASSWORD_CHANGED)
    return {"changed": True}


class ForgotIn(BaseModel):
    email: str


class NewPasswordIn(BaseModel):
    token: str
    new_password: str


class EmailIn(BaseModel):
    email: str
    current_password: str


@router.post("/forgot-password")
def forgot_password(
    body: ForgotIn, request: Request, session: DbSession, afterwards: BackgroundTasks
) -> dict[str, bool]:
    """Emails a link to pick a new password. The answer is the same whether or not someone has this address, and the
    email goes after it, so the time it takes doesn't tell either."""
    mailer = request.app.state.mailer
    if mailer is None:
        raise BookkeepingError("CARDLOT can't send email yet. Ask whoever set CARDLOT up for a link to a new password.")
    found = password_links.link_for_email(session, body.email, request.app.state.address)
    if found is not None:
        user, link = found
        session.commit()
        text = password_links.MAIL.format(username=user.username, link=link)
        afterwards.add_task(mailer.send_or_log, user.email, password_links.SUBJECT, text)
    return {"asked": True}


@router.post("/new-password")
def new_password(
    body: NewPasswordIn, request: Request, session: DbSession, afterwards: BackgroundTasks
) -> dict[str, bool]:
    """The page behind the link. It doesn't sign anyone in: they do that with the new password."""
    user = password_links.use(session, body.token, body.new_password, request.app.state.leaked_password_check)
    session.commit()
    tell(request, afterwards, user.email, user, PASSWORD_CHANGED)
    return {"changed": True}


class InvitationIn(BaseModel):
    token: str


class InvitationPageOut(BaseModel):
    name: str
    email: str
    business: str
    role: str


class AcceptIn(BaseModel):
    token: str
    username: str
    password: str


@router.post("/invitation")
def read_invitation(body: InvitationIn, session: DbSession) -> InvitationPageOut:
    """The page behind an invitation's link (#581). A POST, so the token is in no address and no log."""
    invitation = invitations.find(session, body.token)
    return InvitationPageOut(
        name=invitation.name,
        email=invitation.email,
        business=business.known_as(session),
        role=invitations.role_name(invitation),
    )


@router.post("/accept-invitation")
def accept_invitation(body: AcceptIn, request: Request, session: DbSession) -> dict[str, str]:
    """Makes the login, but doesn't sign anyone in: they do that with their new password."""
    leaked = request.app.state.leaked_password_check
    user = invitations.accept(session, body.token, body.username, body.password, leaked)
    session.commit()
    return {"username": user.username}


@router.get("/email")
def my_email(user: CurrentUser) -> dict[str, str]:
    return {"email": user.email or ""}


@router.put("/email")
def save_my_email(
    body: EmailIn, request: Request, user: CurrentUser, session: DbSession, afterwards: BackgroundTasks
) -> dict[str, str]:
    """Settings › Account. Empty takes it away.
    The address from before hears of it."""
    ask_password(request, session, user, body.current_password)
    before = user.email
    password_links.save_email(session, user, body.email)
    session.commit()
    if user.email != before:
        tell(request, afterwards, before, user, "The email address was changed")
    return {"email": user.email or ""}


class SessionOut(BaseModel):
    """``this_one``: the browser that asks. The time, browser and address are null for a session from before they
    were kept."""

    id: int
    browser: str | None
    address: str | None
    started_at: datetime | None
    this_one: bool


@router.get("/sessions")
def list_sessions(user: CurrentUser, session: DbSession, token: SessionToken) -> list[SessionOut]:
    """Settings › Account, "Where you're signed in": only your own."""
    return [
        SessionOut(
            id=found.id,
            browser=found.browser,
            address=found.address,
            started_at=found.started_at,
            this_one=auth.is_session_of(found, token),
        )
        for found in auth.open_sessions(session, user)
    ]


@router.post("/sign-out-others")
def sign_out_others(user: CurrentUser, session: DbSession, token: SessionToken) -> dict[str, int]:
    """Signs you out everywhere but here. Works on their next click."""
    ended = auth.sign_out_others(session, user, token)
    session.commit()
    return {"signed_out": ended}


@router.get("/me")
def me(request: Request, user: CurrentUser, signed_in: PersonSignedIn, session: DbSession) -> MeOut:
    return MeOut(
        **SignedInOut.for_browser(request, user).model_dump(),
        sign_in_on=bool(request.app.state.sign_in_required),
        second_step_missing=second_step_missing(request, session, signed_in),
        more_businesses=has_front_desk(request) and request.headers.get(MORE_BUSINESSES) == YES,
        seen_by=None if signed_in.id == user.id else signed_in.display_name or signed_in.username,
    )


class SecondStepOut(BaseModel):
    """``required``: it can't be switched off, only moved to another phone."""

    on: bool
    required: bool
    codes_left: int


class ProofIn(BaseModel):
    """``code`` is for who has a second step already: from the app, or a recovery code."""

    current_password: str
    code: str = ""


class NewAppOut(BaseModel):
    """``picture`` is a QR code as a data: address, and ``key`` the same to type by hand."""

    key: str
    picture: str


class CodeIn(BaseModel):
    code: str


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]


def _must_have_second_step(request: Request, session: Session, user: User) -> bool:
    """The front desk doesn't know anyone's role, so it goes by what the businesses said (#443)."""
    is_required = getattr(request.app.state, "second_step_required", None)
    return is_required(session, user) if is_required else is_online(request) and second_step.is_required(user)


@router.get("/second-step")
def my_second_step(request: Request, user: CurrentUser, session: DbSession) -> SecondStepOut:
    return SecondStepOut(
        on=second_step.is_on(session, user),
        required=_must_have_second_step(request, session, user),
        codes_left=second_step.codes_left(session, user),
    )


@router.post("/second-step/start")
def start_second_step(body: ProofIn, request: Request, user: CurrentUser, session: DbSession) -> NewAppOut:
    """Also for a new phone: the app from before works until the first code of the new one."""
    ask_password(request, session, user, body.current_password, body.code)
    new = second_step.start(session, request.app.state.second_step_key, user)
    session.commit()
    return NewAppOut(key=new.key, picture=new.picture)


@router.post("/second-step/confirm")
def confirm_second_step(
    body: CodeIn,
    request: Request,
    user: CurrentUser,
    session: DbSession,
    token: SessionToken,
    afterwards: BackgroundTasks,
) -> RecoveryCodesOut:
    """Signs out this person's other sessions, which may have been started without a second step."""
    codes = second_step.confirm(session, request.app.state.second_step_key, user, body.code)
    auth.sign_out_others(session, user, token)
    session.commit()
    tell(request, afterwards, user.email, user, "An authenticator app was set up")
    return RecoveryCodesOut(recovery_codes=codes)


@router.post("/second-step/recovery-codes")
def new_recovery_codes(
    body: ProofIn, request: Request, user: CurrentUser, session: DbSession, afterwards: BackgroundTasks
) -> RecoveryCodesOut:
    ask_password(request, session, user, body.current_password, body.code)
    codes = second_step.new_codes(session, user)
    session.commit()
    tell(request, afterwards, user.email, user, "New recovery codes were made")
    return RecoveryCodesOut(recovery_codes=codes)


@router.post("/second-step/off")
def second_step_off(
    body: ProofIn, request: Request, user: CurrentUser, session: DbSession, afterwards: BackgroundTasks
) -> dict[str, bool]:
    if _must_have_second_step(request, session, user):
        raise BookkeepingError("Your login can see the bank or manage CARDLOT, so it needs the second step.")
    ask_password(request, session, user, body.current_password, body.code)
    second_step.switch_off(session, user, by=user)
    session.commit()
    tell(request, afterwards, user.email, user, "The second step was switched off")
    return {"on": False}
