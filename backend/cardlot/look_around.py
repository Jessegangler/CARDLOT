"""Look around first (#441): a made-up business to click around in, before a new one has anything of its own.

It is a second CARDLOT inside this one, made the way the practice copy is: its own folder with its own database, which
holds the practice copy's marker, and no connection to eBay, a bank or any other service. The browser says with a header
which of the two it asks, and every request goes to exactly one of them. What is saved there never gets near the real
books, and it is made anew every day, so its dates are always recent.
"""

from __future__ import annotations

import shutil
import threading
import time
from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.engine import Engine
from starlette.datastructures import Headers
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from . import us_time
from .db import session_scope
from .deps import person_signed_in
from .errors import BookkeepingError, NotSignedIn, PermissionDenied
from .front_desk.headers import DESK_ONLY, PASSWORD_AT, PERSON
from .models import utcnow
from .permissions import Permission, require
from .practice_copy import MARKER_FILE_NAME, open_practice_folder
from .services import look_around_business, updates

HEADER = "x-cardlot-look-around"
FOLDER = "look-around"
# Instead of a business's number, so no account of the real CARDLOT is one of this (deps.account_of).
BUSINESS_ID = "look-around"
NOT_FROM_THERE = (
    "This is about your own login and account, and here everything is made up. Go to your own business first."
)
OVER = "Looking around is over. Load this page again."


class LookAround:
    """The made-up CARDLOT of this one. ``make_app`` is ``create_app``, which makes this one too."""

    def __init__(self, folder: Path, make_app: Callable[..., FastAPI]) -> None:
        self._folder = folder
        self._make_app = make_app
        self._lock = threading.Lock()
        self._app: FastAPI | None = None
        self._made_on = ""

    def open(self) -> None:
        """Ready to look around in. Takes a few seconds the first time each day."""
        today = f"{us_time.local(us_time.EASTERN, utcnow()):%Y-%m-%d}"
        with self._lock:
            if self._app is None or self._made_on != today:
                self._throw_away()
                self._app = self._make()
                self._made_on = today

    @property
    def app(self) -> FastAPI | None:
        return self._app

    def _make(self) -> FastAPI:
        open_practice_folder(self._folder)
        app = self._make_app(
            f"sqlite:///{self._folder / 'cardlot.db'}",
            self._folder / "files",
            practice_copy=True,
            business_id=BUSINESS_ID,
            leaked_password_check=lambda _password: False,
            update_checker=updates.UpdateChecker(fetch=_offline),
        )
        with session_scope(app.state.session_factory) as session:
            look_around_business.fill(session)
        return app

    def _throw_away(self) -> None:
        if self._app is not None:
            engine: Engine = self._app.state.session_factory.kw["bind"]
            engine.dispose()
            self._app = None
        if not self._folder.exists():
            return
        if not (self._folder / MARKER_FILE_NAME).exists():
            raise BookkeepingError("There is another folder where the made-up business goes. Nothing was changed.")
        # The marker goes last. Windows deletes no file that is still open, and what is left then has to stay ours.
        for each in self._folder.iterdir():
            if each.is_dir():
                shutil.rmtree(each)
            elif each.name != MARKER_FILE_NAME:
                each.unlink()
        shutil.rmtree(self._folder)


class AskTheRightOne:
    """Sends a request with the header on to the made-up CARDLOT, for who is signed in here and may set this one up."""

    def __init__(self, app: ASGIApp, look_around: LookAround) -> None:
        self._real = app
        self._look_around = look_around

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or HEADER not in Headers(scope=scope):
            await self._real(scope, receive, send)
            return
        # From here nothing may reach the real one, whatever goes wrong.
        try:
            await run_in_threadpool(_check, Request(scope))
        except (NotSignedIn, PermissionDenied) as refused:
            status = 401 if isinstance(refused, NotSignedIn) else 403
            await JSONResponse({"detail": str(refused)}, status)(scope, receive, send)
            return
        made_up = self._look_around.app
        if made_up is None:
            await JSONResponse({"detail": OVER}, 410)(scope, receive, send)
            return
        await made_up({**scope, "headers": _as_its_owner(scope["headers"])}, receive, send)


def not_looking_around(request: Request) -> None:
    """For what the front desk of a server answers itself, before a request gets to any business: logins, and closing
    the account. Those are always the real ones."""
    if HEADER in request.headers:
        raise BookkeepingError(NOT_FROM_THERE)


def _check(request: Request) -> None:
    with request.app.state.session_factory() as session:
        require(person_signed_in(request, session), "look around", Permission.BUSINESS)


def _as_its_owner(headers: list[tuple[bytes, bytes]]) -> list[tuple[bytes, bytes]]:
    """The made-up business believes who its front desk says is there, and hears nothing about the real sign-in."""
    private = (DESK_ONLY.encode(), b"cookie", b"authorization")
    kept = [(name, value) for name, value in headers if not name.lower().startswith(private)]
    owner = {PERSON: look_around_business.OWNERS_KEY, PASSWORD_AT: str(time.time())}
    return [*kept, *((name.encode(), value.encode()) for name, value in owner.items())]


def _offline(_path: str) -> object:
    raise OSError("The made-up business asks nobody anything.")
