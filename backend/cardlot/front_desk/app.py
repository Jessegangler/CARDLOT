"""The front desk itself: what Caddy talks to, and what passes each request on to a business.

Run:  uvicorn cardlot.front_desk.app:app   (scripts/server/cardlot.service)

Until people sign in at the front desk (#443, the last part), it can only pass on for a server with one business. With
more it can't know whose the request is, so it refuses rather than guesses.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from http.cookiejar import CookieJar, DefaultCookiePolicy

import httpx
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect, Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from .businesses import Business, Businesses, DeskProblem
from .server import FROM_DESK, ThisServer, open_all, socket_of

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
# Who the visitor is, is for the front desk to say.
SAID_BY_DESK = {FROM_DESK, "forwarded", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host"}


class NoBusiness(Exception):
    """It isn't clear which business this is for."""


def no_cookies() -> CookieJar:
    """All visitors share a line. By itself httpx keeps the cookies of every answer and adds them to later requests,
    which would sign the next visitor in as the one before."""
    return CookieJar(DefaultCookiePolicy(allowed_domains=[]))


class FrontDesk:
    def __init__(self, businesses: Businesses, server: ThisServer) -> None:
        self.businesses = businesses
        self.server = server
        self._lines: dict[int, httpx.AsyncClient] = {}

    def business_for(self, _request: Request) -> Business:
        """Never from anything the browser may pick itself, such as the address or a header."""
        open_ones = self.businesses.open_ones()
        if len(open_ones) != 1:
            raise NoBusiness
        return open_ones[0]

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


def create_desk(businesses: Businesses, server: ThisServer) -> Starlette:
    desk = FrontDesk(businesses, server)

    @asynccontextmanager
    async def lifespan(_app: Starlette) -> AsyncIterator[None]:
        # Beside the rest, so the first businesses can be used while the last ones still open.
        threading.Thread(target=desk.open_everything, daemon=True).start()
        yield
        await desk.hang_up()

    async def pass_on(request: Request) -> Response:
        path = request.scope["path"]  # not request.url: that ends at a #, and is built from the Host header
        # A path with dots could be read as another one further on.
        if not path.startswith(PASSED_ON) or {".", ".."} & set(path.replace("\\", "/").split("/")):
            return _refused(404, "There is nothing here.")
        try:
            business = await run_in_threadpool(desk.business_for, request)
        except NoBusiness:
            return _refused(503, "CARDLOT isn't set up for this yet.")
        line = desk.line_to(business)
        has_body = "content-length" in request.headers or "transfer-encoding" in request.headers
        asked = line.build_request(
            request.method,
            httpx.URL("http://cardlot", raw_path=_as_it_came(request)),
            headers=_headers_for_business(request),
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
        return _passed_back(answer)

    async def health(_request: Request) -> Response:
        """Whether every business answers. For the server itself: Caddy passes on only /api."""

        def silent() -> list[int]:
            return [each.number for each in businesses.open_ones() if not server.answers(each.number)]

        closed = await run_in_threadpool(silent)
        return JSONResponse({"status": "closed" if closed else "ok", "closed": closed}, 503 if closed else 200)

    routes = [Route("/health", health), Route("/{path:path}", pass_on, methods=METHODS)]
    app = Starlette(routes=routes, lifespan=lifespan)
    app.state.desk = desk
    return app


def _refused(status: int, reason: str) -> JSONResponse:
    return JSONResponse({"detail": reason}, status)


def _as_it_came(request: Request) -> bytes:
    query = request.scope["query_string"]
    path = request.scope["raw_path"].split(b"?")[0]
    return path + b"?" + query if query else path


def _headers_for_business(request: Request) -> list[tuple[str, str]]:
    left_out = ONE_CONNECTION_ONLY | SAID_BY_DESK
    kept = [(name, value) for name, value in request.headers.items() if name not in left_out]
    visitor = request.client.host if request.client else ""
    return [*kept, ("x-forwarded-for", visitor), ("x-forwarded-proto", request.url.scheme)]


def _passed_back(answer: httpx.Response) -> StreamingResponse:
    async def whole() -> AsyncIterator[bytes]:
        try:
            async for part in answer.aiter_raw():
                yield part
        finally:
            await answer.aclose()

    passed = StreamingResponse(whole(), answer.status_code)
    # As a list: an answer can set two cookies.
    passed.raw_headers = [
        (name.lower(), value) for name, value in answer.headers.raw if name.lower().decode() not in ONE_CONNECTION_ONLY
    ]
    return passed


app = create_desk(Businesses(), ThisServer())
