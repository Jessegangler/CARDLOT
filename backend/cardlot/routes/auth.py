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
    """``picture_url``: their profile picture, for signed-in people only; it changes with each new picture. None
    means show the first letter."""

    id: int
    username: str
    display_name: str
    role: str
    picture_url: str | None = None

    @classmethod
    def of(cls, user: User) -> UserOut:
        picture_url = f"/api/users/{user.id}/picture?v={user.picture_name.split('.')[0]}" if user.picture_name else None
        return cls(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            role=user.role.value,
            picture_url=picture_url,
        )


class MeOut(UserOut):
    """``sign_in_on``: the CARDLOT_SIGN_IN setting. While it is off the browser signs itself in, so the app shows no
    Log out and no password form; both appear by themselves at go-live."""

    sign_in_on: bool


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
    """While sign-in is off (CARDLOT_SIGN_IN), sign this computer's browser in without a password.
    Answers 404 when sign-in is on or the request comes from another computer."""
    if request.app.state.sign_in_required or not _from_this_computer(request):
        raise NotFound("Automatic sign-in is off.")
    token, user = auth.auto_sign_in(session)
    session.commit()
    return SignInResponse(token=token, user=UserOut.of(user))


@router.post("/sign-out")
def sign_out(session: DbSession, token: Annotated[str, Depends(bearer_token)]) -> dict[str, bool]:
    auth.sign_out(session, token)
    session.commit()
    return {"signed_out": True}


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


@router.post("/change-password")
def change_password(
    body: ChangePasswordRequest,
    user: CurrentUser,
    session: DbSession,
    token: Annotated[str, Depends(bearer_token)],
) -> dict[str, bool]:
    """Settings › Account. Needs the current password; signs out this person's other sessions."""
    auth.change_password(session, user, body.current_password, body.new_password, keep_token=token)
    session.commit()
    return {"changed": True}


@router.get("/me")
def me(request: Request, user: CurrentUser) -> MeOut:
    return MeOut(**UserOut.of(user).model_dump(), sign_in_on=bool(request.app.state.sign_in_required))
