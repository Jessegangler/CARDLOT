"""Sign in and out: /api/auth/..."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession, bearer_token
from ..errors import NotFound
from ..models import User
from ..services import auth

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Automatic sign-in only answers a browser on the same computer. Vite forwards /api, so the API always sees a
# local client address; the browser's own Host header (Vite passes it through) shows where the browser was
# pointed. A phone on the Wi-Fi (npm run dev -- --host) or a tunnel arrives with another Host, and a proxy that
# adds forwarding headers is relaying someone else, so both are refused.
LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost"}
FORWARDING_HEADERS = ("x-forwarded-for", "forwarded")


def _from_this_computer(request: Request) -> bool:
    client_host = request.client.host if request.client else ""
    addressed_to = request.url.hostname or ""
    forwarded = any(header in request.headers for header in FORWARDING_HEADERS)
    return client_host in LOOPBACK_HOSTS and addressed_to in LOOPBACK_HOSTS and not forwarded


class SignInRequest(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    id: int
    username: str
    display_name: str
    role: str

    @classmethod
    def of(cls, user: User) -> UserOut:
        return cls(id=user.id, username=user.username, display_name=user.display_name, role=user.role.value)


class SignInResponse(BaseModel):
    token: str
    user: UserOut


@router.post("/sign-in")
def sign_in(body: SignInRequest, session: DbSession) -> SignInResponse:
    token, user = auth.sign_in(session, body.username, body.password)
    session.commit()
    return SignInResponse(token=token, user=UserOut.of(user))


@router.post("/auto-sign-in")
def auto_sign_in(request: Request, session: DbSession) -> SignInResponse:
    """Testing only (CARDLOT_AUTO_SIGN_IN_USER): sign this computer's browser in without a password.
    Answers 404 when the setting is off or the request comes from another computer."""
    username = request.app.state.auto_sign_in_user
    if not username or not _from_this_computer(request):
        raise NotFound("Automatic sign-in is off.")
    token, user = auth.auto_sign_in(session, username)
    session.commit()
    return SignInResponse(token=token, user=UserOut.of(user))


@router.post("/sign-out")
def sign_out(session: DbSession, token: Annotated[str, Depends(bearer_token)]) -> dict[str, bool]:
    auth.sign_out(session, token)
    session.commit()
    return {"signed_out": True}


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.of(user)
