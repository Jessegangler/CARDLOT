"""Counts what goes wrong and what is slow in one program on a server, for whoever keeps CARDLOT running (#445).

Only what kind of error it was, where in CARDLOT's code, and which address was slow. Never an error's own words: those
can hold a buyer's name, a price or a key. The words are in the server's journal, which stays on the server.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import TracebackType

from starlette.types import ASGIApp, Message, Receive, Scope, Send

OUR_CODE = Path(__file__).resolve().parent
# CARDLOT's own, and uvicorn's: that is where an error ends up that nothing caught.
LISTENED_TO = ("cardlot", "uvicorn.error")
KEPT_FOR = timedelta(days=7)
MOST_KINDS = 100
SLOW_SECONDS = 3.0


@dataclass
class Trouble:
    what: str
    times: int = 0
    last_at: datetime = datetime.min.replace(tzinfo=UTC)
    longest_seconds: float = 0


class Troubles(logging.Handler):
    """Since this program started. ``listen`` until ``stop``."""

    def __init__(self) -> None:
        super().__init__(logging.ERROR)
        self._lock = threading.Lock()
        self._errors: dict[str, Trouble] = {}
        self._slow: dict[str, Trouble] = {}

    def listen(self) -> None:
        for name in LISTENED_TO:
            logging.getLogger(name).addHandler(self)

    def stop(self) -> None:
        for name in LISTENED_TO:
            logging.getLogger(name).removeHandler(self)

    def emit(self, record: logging.LogRecord) -> None:
        kind, _, trace = record.exc_info or (None, None, None)
        name = kind.__name__ if kind else "Problem"
        self._count(self._errors, f"{name} at {_place(trace) or _short(record.pathname, record.lineno)}")

    def slow(self, address: str, seconds: float) -> None:
        self._count(self._slow, address, seconds)

    def errors(self) -> list[Trouble]:
        return self._newest(self._errors)

    def slow_ones(self) -> list[Trouble]:
        return self._newest(self._slow)

    def _count(self, kept: dict[str, Trouble], what: str, seconds: float = 0) -> None:
        with self._lock:
            if what not in kept and len(kept) >= MOST_KINDS:
                del kept[min(kept, key=lambda each: kept[each].last_at)]
            trouble = kept.setdefault(what, Trouble(what))
            trouble.times += 1
            trouble.last_at = datetime.now(UTC)
            trouble.longest_seconds = max(trouble.longest_seconds, round(seconds, 1))

    def _newest(self, kept: dict[str, Trouble]) -> list[Trouble]:
        since = datetime.now(UTC) - KEPT_FOR
        with self._lock:
            lately = [Trouble(**vars(each)) for each in kept.values() if each.last_at > since]
        return sorted(lately, key=lambda each: each.last_at, reverse=True)


class CountSlowPages:
    """Until the answer starts, because how fast a visitor's own line takes in a download says nothing about us."""

    def __init__(self, app: ASGIApp, troubles: Troubles, slow_seconds: float = SLOW_SECONDS) -> None:
        self._app, self._troubles, self._slow_seconds = app, troubles, slow_seconds

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        started = time.monotonic()

        async def timed(message: Message) -> None:
            seconds = time.monotonic() - started
            if message["type"] == "http.response.start" and seconds >= self._slow_seconds:
                # As it is in the code, such as /api/cards/{card_id}: the real one may hold what someone searched for.
                address = getattr(scope.get("route"), "path", "an unknown address")
                self._troubles.slow(f"{scope['method']} {address}", seconds)
            await send(message)

        await self._app(scope, receive, timed)


def _place(trace: TracebackType | None) -> str:
    """The last line of our own that it went through."""
    place = ""
    while trace is not None:
        file = trace.tb_frame.f_code.co_filename
        if Path(file).is_relative_to(OUR_CODE):
            place = _short(file, trace.tb_lineno)
        trace = trace.tb_next
    return place


def _short(file: str, line: int) -> str:
    path = Path(file)
    return f"{path.relative_to(OUR_CODE) if path.is_relative_to(OUR_CODE) else path.name}:{line}"
