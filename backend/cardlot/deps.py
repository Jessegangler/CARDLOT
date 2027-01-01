"""FastAPI dependencies shared by every route: the database session and the signed-in user."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Request, Response
from sqlalchemy.orm import Session

from .db import start_transaction
from .errors import BookkeepingError, NotSignedIn, PasswordNeeded, PermissionDenied, SomeoneElseNow
from .front_desk.headers import PASSWORD_AT, PERSON, SECOND_STEP, SUPPORT, YES
from .models import User
from .permissions import ROUTE_PERMISSIONS, WORDS, Permission, permissions_of, require, shows_figures
from .services import desk_people, second_step, see_as, support
from .services.auth import DEVICE_KEPT_FOR, counts_still, typed_password_lately, user_for_token

BEARER_PREFIX = "Bearer "
COOKIE_PATH = "/api"
DEVICE = "_device"  # after the session cookie's name
# What browsers put in Sec-Fetch-Site. Older ones, and http pages away from this computer, leave it out.
OWN_PAGE, TYPED_ADDRESS = "same-origin", "none"
ONLY_READS = "GET"
ACCOUNT_HEADER = "x-cardlot-account"
WHO_IS_IN = "/api/auth/me"
SOMEONE_ELSE = "Someone else signed in here meanwhile, so nothing was done. Load this page again."
# All that someone can do who still has to set up the second step.
TO_SET_UP_SECOND_STEP = {
    "/api/auth/me",
    "/api/auth/second-step",
    "/api/auth/second-step/start",
    "/api/auth/second-step/confirm",
}
# These wait for eBay, the bank or another service, only read, or save through a connection of their own (backups,
# updates), and signing in saves in steps. They must not keep everyone else from saving meanwhile.
SAVES_IN_ITS_OWN_TIME = (
    "/api/auth/",
    "/api/backups",
    "/api/update",
    "/api/bookkeeping/bank-connections",
    "/api/bookkeeping/payouts/from-ebay",
    "/api/connections/",
    "/api/help/",
    "/api/person-data/find",
    "/api/sabo/cards/{card_id}/sold-on-ebay",
    "/api/sabo/double-sales/",
    "/api/sabo/ebay/",
    "/api/sabo/cards/{card_id}/end-listing",
    "/api/sabo/cards/{card_id}/listed-by-hand",
    "/api/sabo/choices",
    "/api/sabo/list-again/",
    "/api/sabo/listing-fees",
    "/api/sabo/listings",
    "/api/sabo/lots",
    "/api/sabo/price-checks",
    "/api/sabo/buy-check",
    "/api/sabo/table-prices",
    "/api/sabo/still-live/",
)


# Too much to lose to a browser that was left open, so these ask for the password again (#438): connecting a bank or
# a shop, who gets in and what they may do, and taking everything out or putting it back.
ASKS_PASSWORD_AGAIN = {
    ("POST", "/api/bookkeeping/bank-connections/link"),
    ("POST", "/api/sabo/ebay/sign-in"),
    ("POST", "/api/connections/ebay-notices"),
    ("POST", "/api/connections/ebay/app-id"),
    ("POST", "/api/connections/ebay/cert-id"),
    ("POST", "/api/connections/ebay/redirect-name"),
    ("POST", "/api/connections/bank/client-id"),
    ("POST", "/api/connections/bank/secret"),
    ("POST", "/api/connections/whatnot/key"),
    ("POST", "/api/connections/youtube/key"),
    ("POST", "/api/roles"),
    ("PUT", "/api/roles/{role_id}"),
    ("DELETE", "/api/roles/{role_id}"),
    ("PATCH", "/api/users/{user_id}"),
    ("PUT", "/api/users/{user_id}/permissions"),
    ("POST", "/api/people/invitations"),
    ("POST", "/api/people/invitations/{invitation_id}/send-again"),
    ("POST", "/api/people/{user_id}/switch-off"),
    ("POST", "/api/people/{user_id}/switch-on"),
    ("POST", "/api/people/{user_id}/hand-over"),
    ("POST", "/api/download-everything"),
    ("GET", "/api/download-everything/{name}"),
    ("POST", "/api/person-data/delete"),
    ("GET", "/api/backups/{name}/download"),
    ("GET", "/api/backups/zips/{name}/download"),
    ("PUT", "/api/backups/second-folder"),
    ("POST", "/api/backups/restore"),
    ("POST", "/api/support"),
    ("POST", "/api/backups/restore/undo"),
}


# The rest of this is the login itself, which stays its owner's: their email address, sessions and second step.
LOGIN = "/api/auth/"
STOP_SEEING_AS = ("DELETE", "/api/auth/see-as")
WHILE_SEEING_AS = {("GET", "/api/auth/me"), STOP_SEEING_AS}
# What these answer goes by whose login asks, not only by what it may do. So whoever may do as much still gets something
# else, such as no other owner's tax rate (services/owners_money.py), and "See as" must not get around that.
GOES_BY_LOGIN = {
    "/api/performance/owners",
    "/api/performance/owners/pay-out",
    "/api/performance/owners/{owner_id}/hours",
    "/api/performance/owners/{owner_id}/pdf",
    "/api/purchase-draft",
}


def get_session(request: Request) -> Iterator[Session]:
    """One session per request. Routes that change data call ``session.commit()`` themselves before returning,
    so a failed commit is reported to the screen instead of after the response was sent."""
    session = request.app.state.session_factory()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


DbSession = Annotated[Session, Depends(get_session)]


def session_cookie(request: Request) -> str:
    """The cookie's name. Cookies are shared by every CARDLOT on this computer, so the practice copy has its own."""
    return "cardlot_practice" if request.app.state.practice_copy else "cardlot_session"


def keep_signed_in(request: Request, response: Response, token: str) -> None:
    """Gives the browser its session where no script on a page can read it (#438). It goes when the browser closes,
    and the server ends it before that when it runs out."""
    secure = is_online(request)  # online it is https only; a PC at home has no https
    response.set_cookie(
        session_cookie(request), token, path=COOKIE_PATH, httponly=True, samesite="strict", secure=secure
    )


def device_of(request: Request) -> str | None:
    return request.cookies.get(session_cookie(request) + DEVICE)


def keep_device(request: Request, response: Response, device: str) -> None:
    """Lets the next sign-in see that it is the same browser. It opens nothing by itself, and stays after Log out."""
    response.set_cookie(
        session_cookie(request) + DEVICE,
        device,
        max_age=int(DEVICE_KEPT_FOR.total_seconds()),
        path=COOKIE_PATH,
        httponly=True,
        samesite="strict",
        secure=is_online(request),
    )


def forget_session(request: Request, response: Response) -> None:
    response.delete_cookie(session_cookie(request), path=COOKIE_PATH)


def session_token(request: Request) -> str:
    """The browser's cookie, or the Authorization header of a program that isn't one."""
    authorization = request.headers.get("authorization", "")
    if authorization.startswith(BEARER_PREFIX):
        return authorization.removeprefix(BEARER_PREFIX)
    token = request.cookies.get(session_cookie(request))
    if not token:
        raise NotSignedIn("Please sign in.")
    # A browser adds the cookie by itself, also when another page asks. SameSite stops other sites, and this stops
    # other pages of the same site, such as another program on this computer.
    if request.headers.get("sec-fetch-site", OWN_PAGE) not in (OWN_PAGE, TYPED_ADDRESS):
        raise PermissionDenied("That came from another page, so nothing was done. Open CARDLOT itself.")
    return token


SessionToken = Annotated[str, Depends(session_token)]


def has_front_desk(request: Request) -> bool:
    """One of several businesses on a server. People sign in at the desk, which says who asks; no cookie counts here."""
    return bool(request.app.state.business_id)


def person_signed_in(request: Request, session: DbSession) -> User:
    """Always who signed in themselves. Routes take ``CurrentUser``; this is only for what is about seeing CARDLOT as
    someone else."""
    if has_front_desk(request):
        if came_in_as := request.headers.get(SUPPORT):
            user = support.signed_in(session)
            if came_in_as != account_of(request, user):
                raise NotSignedIn(support.OVER)
            return user
        return desk_people.signed_in(session, request.headers.get(PERSON, ""))
    return user_for_token(session, session_token(request))


PersonSignedIn = Annotated[User, Depends(person_signed_in)]


def current_user(request: Request, session: DbSession) -> User:
    """Whose CARDLOT this is: the signed-in person, or who they see it as. Nothing can be saved then.

    Worked out once per request. A save can wait for its turn after ``check_permission``, and if "See as" starts
    meanwhile, it must still be saved under the name that was checked."""
    if not hasattr(request.state, "person"):
        if has_front_desk(request):  # no "See as" there (``see_as_session``)
            request.state.person = person_signed_in(request, session)
        else:
            request.state.person = see_as.person_shown(session, session_token(request))
    return request.state.person


def see_as_session(request: Request) -> str:
    """The session that "See as" belongs to. Behind a front desk there is none here: the desk has the sessions, and a
    business only hears who asks. So it is refused there, for support too."""
    if has_front_desk(request):
        raise BookkeepingError("Seeing CARDLOT as someone else doesn't work on this server yet.")
    return session_token(request)


SeeAsSession = Annotated[str, Depends(see_as_session)]


def password_typed_lately(request: Request, session: Session) -> bool:
    if has_front_desk(request):
        return counts_still(float(request.headers.get(PASSWORD_AT, 0)))
    return typed_password_lately(session, session_token(request))


CurrentUser = Annotated[User, Depends(current_user)]


def account_of(request: Request, user: User) -> str:
    """This person at this business. The browser keeps what it holds apart by it, and sends it with every request."""
    return f"{request.app.state.business_id}.{user.id}"


def check_account(request: Request, user: User) -> None:
    """All tabs of a browser share one cookie. After someone else signed in, or picked another business, in one tab, a
    tab that was still open must not save the first one's work under their name (#443). What it says about itself only
    ever refuses: the cookie alone decides who is signed in."""
    opened_as = request.headers.get(ACCOUNT_HEADER)
    if opened_as is not None and opened_as != account_of(request, user):
        raise SomeoneElseNow(SOMEONE_ELSE)


def check_account_to_go_back(request: Request, session: Session, signed_in: User) -> None:
    """Going back is for the tabs of who signed in: opened as themselves, or as the one they see CARDLOT as. Without
    asking whether they may still see that person."""
    if has_front_desk(request):
        return check_account(request, signed_in)
    opened_as = request.headers.get(ACCOUNT_HEADER)
    seen = see_as.person_picked(session, session_token(request))
    if seen is None or opened_as != account_of(request, seen):
        check_account(request, signed_in)


def is_online(request: Request) -> bool:
    return request.app.state.restart is not None


def second_step_missing(request: Request, session: Session, user: User) -> bool:
    """Online, owners and whoever sees the bank can't do without it (#438)."""
    if not is_online(request) or not second_step.is_required(user):
        return False
    if has_front_desk(request):
        return request.headers.get(SECOND_STEP) != YES
    return not second_step.is_on(session, user)


def only_looks(method: str, path: str) -> bool:
    """What works while someone sees CARDLOT as another person: reading, but not their login, nor what is so risky
    that it asks for a password, such as a backup. History would say the other person did that."""
    if (method, path) in WHILE_SEEING_AS:
        return True
    return method == ONLY_READS and not path.startswith(LOGIN) and (method, path) not in ASKS_PASSWORD_AGAIN


def check_permission(request: Request, session: DbSession) -> None:
    """Asked before every route (#437). A route that nobody gave a permission is refused, and so is a person who
    doesn't have the one it needs. Read from the database each time, so a change counts from the next click.

    Changes then go one at a time (#81): the next person's waits until this one is saved, a moment later. Otherwise two
    people saving together could both find the same card still for sale, or both pick the same serial."""
    route = request.scope.get("route")
    needed = ROUTE_PERMISSIONS.get((request.method, route.path)) if route is not None else None
    if needed is None:
        raise PermissionDenied("This isn't open to anyone yet: no permission is set for it.")
    request.state.route = route  # for visibility.py, with what this person may see
    if needed is not Permission.OPEN:
        signed_in = person_signed_in(request, session)
        if support.is_support(signed_in) and request.method != ONLY_READS:
            raise PermissionDenied("Support can look here, and change nothing.")
        if support.is_support(signed_in) and route.path in support.DOWNLOADS:
            raise PermissionDenied("Support can look here, and download nothing.")
        if (request.method, route.path) == STOP_SEEING_AS:  # always works, so nobody gets stuck
            check_account_to_go_back(request, session, signed_in)
            return
        user = current_user(request, session)
        request.state.may = permissions_of(user)  # while someone sees it as another person: what that person may see
        if route.path != WHO_IS_IN:
            check_account(request, user)
        if route.path not in TO_SET_UP_SECOND_STEP and second_step_missing(request, session, signed_in):
            raise PermissionDenied("Set up the second step at sign-in first.")
        if user.id != signed_in.id:
            name = user.display_name or user.username
            if not only_looks(request.method, route.path):
                raise PermissionDenied(f"You are looking at CARDLOT as {name}, so nothing is saved. Go back first.")
            if route.path in GOES_BY_LOGIN:
                raise PermissionDenied(f"Only {name}'s own login gets this, so you can't see it as them.")
        require(user, WORDS.get(needed, "do this"), needed)
        asks = request.app.state.sign_in_required and (request.method, route.path) in ASKS_PASSWORD_AGAIN
        if asks and not password_typed_lately(request, session):
            raise PasswordNeeded("Type your password again first.")
        if getattr(request.state, "sent_a_hidden_amount", False) and not shows_figures(request.state.may):
            raise BookkeepingError("An amount in this is hidden from you ($•••). Type that part again.")
        if request.method != ONLY_READS and not route.path.startswith(SAVES_IN_ITS_OWN_TIME):
            start_transaction(session)
            # Their login may have been switched off, or signed out, during the wait.
            session.refresh(user)
            person_signed_in(request, session)


# "Only on the PC itself" is this one check, so the online version (#81) can change it in one place.
# Vite forwards /api, so the API always sees a local client address; the browser's own Host header (Vite passes it
# through) shows where the browser was pointed. A phone on the Wi-Fi (npm run dev -- --host) or a tunnel arrives with
# another Host, and a proxy that adds forwarding headers is relaying someone else, so both are refused.
LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}
FORWARDING_HEADERS = ("x-forwarded-for", "forwarded")


def from_this_pc(request: Request) -> bool:
    client_host = request.client.host if request.client else ""
    addressed_to = request.url.hostname or ""
    forwarded = any(header in request.headers for header in FORWARDING_HEADERS)
    return client_host in LOCAL_HOSTS and addressed_to in LOCAL_HOSTS and not forwarded


def on_this_pc(request: Request, what: str) -> None:
    if not from_this_pc(request):
        raise BookkeepingError(f"{what} is only done on the PC that runs CARDLOT.")
