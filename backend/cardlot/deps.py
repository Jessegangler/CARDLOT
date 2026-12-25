"""FastAPI dependencies shared by every route: the database session and the signed-in user."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Header, Request
from sqlalchemy.orm import Session

from .db import start_transaction
from .errors import BookkeepingError, NotSignedIn, PermissionDenied
from .models import User
from .permissions import ROUTE_PERMISSIONS, WORDS, Permission, require
from .services.auth import user_for_token

BEARER_PREFIX = "Bearer "
ONLY_READS = "GET"
# These wait for eBay or the bank, or save through a connection of their own (backups, updates), and signing in saves
# in steps. They must not keep everyone else from saving meanwhile.
SAVES_IN_ITS_OWN_TIME = (
    "/api/auth/",
    "/api/backups",
    "/api/update",
    "/api/bookkeeping/bank-connections",
    "/api/bookkeeping/payouts/from-ebay",
    "/api/sabo/cards/{card_id}/sold-on-ebay",
    "/api/sabo/double-sales/",
    "/api/sabo/ebay/",
    "/api/sabo/list-again/",
    "/api/sabo/listings",
    "/api/sabo/price-checks",
    "/api/sabo/still-live/",
)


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


def bearer_token(authorization: Annotated[str | None, Header()] = None) -> str:
    if not authorization or not authorization.startswith(BEARER_PREFIX):
        raise NotSignedIn("Please sign in.")
    return authorization.removeprefix(BEARER_PREFIX)


def current_user(session: DbSession, token: Annotated[str, Depends(bearer_token)]) -> User:
    return user_for_token(session, token)


CurrentUser = Annotated[User, Depends(current_user)]


def check_permission(
    request: Request, session: DbSession, authorization: Annotated[str | None, Header()] = None
) -> None:
    """Asked before every route (#437). A route that nobody gave a permission is refused, and so is a person who
    doesn't have the one it needs. Read from the database each time, so a change counts from the next click.

    Changes then go one at a time (#81): the next person's waits until this one is saved, a moment later. Otherwise two
    people saving together could both find the same card still for sale, or both pick the same serial."""
    route = request.scope.get("route")
    needed = ROUTE_PERMISSIONS.get((request.method, route.path)) if route is not None else None
    if needed is None:
        raise PermissionDenied("This isn't open to anyone yet: no permission is set for it.")
    if needed is not Permission.OPEN:
        require(current_user(session, bearer_token(authorization)), WORDS.get(needed, "do this"), needed)
        if request.method != ONLY_READS and not route.path.startswith(SAVES_IN_ITS_OWN_TIME):
            start_transaction(session)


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
