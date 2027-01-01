"""The front desk itself: what Caddy talks to. People sign in here (sign_in.py), and it passes each request on to the
business they are in.

Run:  uvicorn --factory cardlot.front_desk.app:this_server   (scripts/server/cardlot.service)
"""

from __future__ import annotations

import logging
import threading
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from http.cookiejar import CookieJar, DefaultCookiePolicy
from pathlib import Path
from typing import Any

import httpx
from fastapi import Depends, FastAPI
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect, Request
from starlette.responses import HTMLResponse, JSONResponse, Response, StreamingResponse

from .. import __version__
from ..config import DeskSettings, load_desk_settings
from ..db import make_session_factory, session_scope
from ..deps import session_token
from ..error_answers import add_error_answers
from ..errors import NotFound
from ..leaked_passwords import is_leaked
from ..look_around import not_looking_around
from ..models import as_utc
from ..routes import papers
from ..services import auth, second_step
from ..troubles import Troubles
from . import accounts, closing, sign_in
from .businesses import DESK_DIR, Business, Businesses, DeskProblem
from .ebay_for_all import EbayForAll
from .headers import DESK_ONLY, MORE_BUSINESSES, PASSWORD_AT, PERSON, SECOND_STEP, SUPPORT, YES
from .keep_backed_up import keep_backed_up
from .server import ThisServer, open_all, socket_of
from .versions import COOKIE, HEADER, Versions
from .watching import Watch, is_watcher

logger = logging.getLogger("uvicorn.error")

PASSED_ON = "/api/"  # nothing else of a business can be reached from outside
METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]
CONNECT_SECONDS = 5
# So one business with many slow requests, such as a huge import, can't take up the front desk for the others.
AT_ONCE_PER_BUSINESS = 40
# These are about one connection, not about the request (RFC 9110, 7.6.1).
ONE_CONNECTION_ONLY = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
}
# Who the visitor is, is for the front desk to say. What signs them in here stays here: with it, one business could act
# as them at another.
SAID_BY_DESK = {"forwarded", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "cookie", "authorization"}
KEPT_FROM_BROWSER = ONE_CONNECTION_ONLY | {"set-cookie"}


class NoBusiness(Exception):
    """They are signed in, but not in a business yet."""


@dataclass(frozen=True)
class Visit:
    """Who asks, at which business, and what that business hears about them."""

    business: Business
    headers: dict[str, str]


def no_cookies() -> CookieJar:
    """All visitors share a line. By itself httpx keeps the cookies of every answer and adds them to later requests,
    which would sign the next visitor in as the one before."""
    return CookieJar(DefaultCookiePolicy(allowed_domains=[]))


class FrontDesk:
    def __init__(
        self, businesses: Businesses, server: ThisServer, versions: Versions, session_factory: sessionmaker[Session]
    ) -> None:
        self.businesses = businesses
        self.server = server
        self.versions = versions
        self.session_factory = session_factory
        self._lines: dict[int, httpx.AsyncClient] = {}

    def visit_of(self, request: Request) -> Visit:
        """From the sign-in alone. Never from anything else the browser says, such as the address or a header."""
        token = session_token(request)
        with session_scope(request.app.state.session_factory) as session:
            person = auth.user_for_token(session, token)
            picked = accounts.picked(session, token)
            mine = {each.business_number: each.desk_key for each in accounts.memberships(session, person)}
            everyone = self.businesses.open_ones()
            open_ones = [each for each in everyone if each.number in mine]
            helps = accounts.is_helper(session, person) and second_step.is_on(session, person)
            may_ask = everyone if helps else open_ones
            business = next((each for each in may_ask if picked and each.number == picked.business_number), None)
            if business is None:
                raise NoBusiness
            # Whether support is let in, is for the business to say, at each request.
            who = {PERSON: mine[business.number]} if business in open_ones else {SUPPORT: picked.account}
            row = accounts.session_row(session, token)
            typed_at = row.password_at or row.started_at
            headers = {**who, PASSWORD_AT: str(as_utc(typed_at).timestamp())}
            if second_step.is_on(session, person):
                headers[SECOND_STEP] = YES
            if len(open_ones) > 1 or helps or accounts.is_operator(session, person):
                headers[MORE_BUSINESSES] = YES
            return Visit(business, headers)

    def line_to(self, business: Business) -> httpx.AsyncClient:
        if business.number not in self._lines:
            limits = httpx.Limits(max_connections=AT_ONCE_PER_BUSINESS)
            # Only connecting has a limit: an import may take minutes to answer.
            self._lines[business.number] = httpx.AsyncClient(
                transport=httpx.AsyncHTTPTransport(uds=socket_of(business.number), limits=limits),
                cookies=no_cookies(),
                timeout=httpx.Timeout(None, connect=CONNECT_SECONDS, pool=CONNECT_SECONDS),
            )
        return self._lines[business.number]

    async def hang_up(self) -> None:
        for line in self._lines.values():
            await line.aclose()

    def open_everything(self) -> None:
        try:
            self.businesses.clean_up(self.server)
        except DeskProblem as problem:
            logger.error("A half-made business could not be deleted: %s", problem)
        for problem in open_all(self.server, self.businesses.open_ones()):
            logger.error(problem)
        # Last, so that a deletion that goes wrong keeps nobody else out.
        closing.delete_what_is_closed(self.businesses, self.server, self.session_factory)


def create_desk(
    desk_dir: Path,
    server: ThisServer,
    settings: DeskSettings,
    leaked: Callable[[str], bool] = is_leaked,
    versions: Versions | None = None,
) -> FastAPI:
    businesses = Businesses(desk_dir)
    session_factory = make_session_factory(accounts.open_database(desk_dir))
    desk = FrontDesk(businesses, server, versions or Versions(), session_factory)
    ebay = EbayForAll(businesses, server, settings.notice_receiver)
    troubles = Troubles()
    watch = Watch(businesses, server, desk_dir, settings.address, troubles)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        troubles.listen()
        # Beside the rest, so the first businesses can be used while the last ones still open.
        threading.Thread(target=desk.open_everything, daemon=True).start()
        stop = threading.Event()
        threading.Thread(target=keep_backed_up, args=(desk_dir, stop), daemon=True).start()
        closed = (businesses, server, session_factory, stop)
        threading.Thread(target=closing.keep_deleting, args=closed, daemon=True).start()
        threading.Thread(target=ebay.keep_going, args=(stop,), daemon=True).start()
        threading.Thread(target=watch.keep_looking, args=(stop,), daemon=True).start()
        yield
        stop.set()
        troubles.stop()
        await desk.hang_up()

    async def pass_on(request: Request) -> Response:
        path = request.scope["path"]  # not request.url: that ends at a #, and is built from the Host header
        # A path with dots could be read as another one further on.
        if not path.startswith(PASSED_ON) or {".", ".."} & set(path.replace("\\", "/").split("/")):
            return _refused(404, "There is nothing here.")
        try:
            visit = await run_in_threadpool(desk.visit_of, request)
        except NoBusiness:
            return JSONResponse({"detail": "Pick a business first.", "pick_business": True}, 403)
        business = visit.business
        if why := closing.why_not(business, request.method, path):
            return _refused(403, why)
        line = desk.line_to(business)
        has_body = "content-length" in request.headers or "transfer-encoding" in request.headers
        asked = line.build_request(
            request.method,
            httpx.URL("http://cardlot", raw_path=_as_it_came(request)),
            headers=_headers_for_business(request, visit),
            content=request.stream() if has_body else None,
        )
        try:
            answer = await line.send(asked, stream=True)
        except (httpx.ConnectError, httpx.PoolTimeout, httpx.ConnectTimeout):
            return _refused(503, "CARDLOT is starting, or very busy. Try again in a moment.")
        except ClientDisconnect:
            return Response(status_code=499)  # nobody is there to read it
        except httpx.HTTPError as problem:
            logger.warning("Business %s broke off an answer: %r", business.number, problem)
            return _refused(502, "CARDLOT stopped halfway. Look if it was saved before you try again.")
        passed = _passed_back(answer)
        version = desk.versions.of(business.number)
        passed.headers[HEADER] = version
        if version and request.cookies.get(COOKIE) != version:
            passed.set_cookie(COOKIE, version, httponly=True, secure=True, samesite="lax")
        return passed

    async def page(request: Request) -> Response:
        """The page that starts the screens, in the version of the business this browser was in last (versions.py). The
        browser sends the sign-in only to /api, so that comes from a cookie of its own, which opens nothing."""
        text = await run_in_threadpool(desk.versions.page, request.cookies.get(COOKIE, ""))
        return HTMLResponse(text, headers={"Cache-Control": "no-cache"})

    async def health(_request: Request) -> Response:
        """Whether every business answers. For the server itself: Caddy passes on only /api."""

        def silent() -> list[int]:
            return [each.number for each in businesses.open_ones() if not server.answers(each.number)]

        closed = await run_in_threadpool(silent)
        return JSONResponse({"status": "closed" if closed else "ok", "closed": closed}, 503 if closed else 200)

    def watched(request: Request) -> dict[str, Any]:
        """For the watcher at another company (watcher/)."""
        password = settings.watch_password
        if not password or not is_watcher(password, request.headers.get("authorization", "")):
            raise NotFound("There is nothing here.")
        return watch.now()

    def desk_health() -> dict[str, str | bool]:
        """As a business says it. The sign-in page asks here whether to sign in with an email address."""
        return {"status": "ok", "version": __version__, "practice_copy": False, "sign_in_by_email": True}

    app = FastAPI(title="CARDLOT front desk", lifespan=lifespan, openapi_url=None, redirect_slashes=False)
    app.state.desk = desk
    app.state.businesses = businesses
    app.state.ebay_for_all = ebay
    app.state.watch = watch
    app.state.server = server
    app.state.address = settings.address
    app.state.mailer = settings.mailer
    app.state.leaked_password_check = leaked
    app.state.session_factory = session_factory
    app.state.second_step_key = second_step.load_key(desk_dir)
    app.state.second_step_required = accounts.needs_second_step
    # Always online, always with sign-in, and not a business itself (deps.py asks these).
    app.state.restart = lambda: None
    app.state.sign_in_required, app.state.practice_copy, app.state.business_id = True, False, ""
    add_error_answers(app)

    app.add_route("/health", health)
    app.add_route("/page", page)
    app.add_api_route("/api/health", desk_health)
    app.add_api_route("/api/watch", watched)
    app.add_route("/api/auth/me", pass_on)  # what someone may do is for the business to say
    its_own_business = [Depends(not_looking_around)]
    app.include_router(sign_in.router, dependencies=its_own_business)
    app.include_router(closing.router, dependencies=its_own_business)
    app.add_route("/api/auth/{path:path}", nothing_here, methods=METHODS)
    # Everyone may read these, also without signing in.
    app.add_api_route("/api/papers", papers.list_papers)
    for its_own in ("to-agree", "agreements"):
        app.add_route(f"/api/papers/{its_own}", pass_on)
    app.add_api_route("/api/papers/{key}", papers.read_paper)
    app.add_route("/{path:path}", pass_on, methods=METHODS)
    return app


async def nothing_here(_request: Request) -> Response:
    return _refused(404, "There is nothing here.")


def _refused(status: int, reason: str) -> JSONResponse:
    return JSONResponse({"detail": reason}, status)


def _as_it_came(request: Request) -> bytes:
    query = request.scope["query_string"]
    path = request.scope["raw_path"].split(b"?")[0]
    return path + b"?" + query if query else path


def _headers_for_business(request: Request, visit: Visit) -> list[tuple[str, str]]:
    left_out = ONE_CONNECTION_ONLY | SAID_BY_DESK
    kept = [
        (name, value)
        for name, value in request.headers.items()
        if name not in left_out and not name.startswith(DESK_ONLY)
    ]
    visitor = request.client.host if request.client else ""
    return [*kept, *visit.headers.items(), ("x-forwarded-for", visitor), ("x-forwarded-proto", request.url.scheme)]


def _passed_back(answer: httpx.Response) -> StreamingResponse:
    async def whole() -> AsyncIterator[bytes]:
        try:
            async for part in answer.aiter_raw():
                yield part
        finally:
            await answer.aclose()

    passed = StreamingResponse(whole(), answer.status_code)
    passed.raw_headers = [
        (name.lower(), value) for name, value in answer.headers.raw if name.lower().decode() not in KEPT_FROM_BROWSER
    ]
    return passed


def this_server() -> FastAPI:
    return create_desk(DESK_DIR, ThisServer(), load_desk_settings())
