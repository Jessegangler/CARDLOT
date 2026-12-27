"""Sends what someone asks us from inside CARDLOT to whoever answers (#452), by email. Off until there is a mail service
and an address to send to (config.py).

Only what the screen shows is sent: what they typed, where to answer, the page, the version and which request failed
last. Never an error's own words, which can name a buyer or a price, and nothing from the books."""

from __future__ import annotations

import enum
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field

from .errors import TooManyTries
from .mailer import Mailer

HOUR_SECONDS = 60 * 60
DAY_SECONDS = 24 * HOUR_SECONDS
MAX_PER_PERSON_PER_HOUR = 5
MAX_PER_DAY = 50


class AskedKind(enum.StrEnum):
    QUESTION = "question"
    IDEA = "idea"


# The same words at the start each time, so a mailbox can sort them.
SUBJECTS = {AskedKind.QUESTION: "CARDLOT question", AskedKind.IDEA: "CARDLOT idea"}
NO_ERROR = "none"


class SendLimit:
    """The mail service also sends the links for a forgotten password, and allows only so many mails. So nobody may use
    them up here. Counted in memory: a restart forgets it, and each business on a server counts its own."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._sent: deque[tuple[float, int]] = deque()  # when, and by whom; never more than MAX_PER_DAY

    def count(self, person_id: int) -> None:
        """Counts one mail, also one that then fails: the mail service may count it too. Refuses one too many."""
        with self._lock:
            now = self._clock()
            while self._sent and self._sent[0][0] <= now - DAY_SECONDS:
                self._sent.popleft()
            theirs = sum(who == person_id and when > now - HOUR_SECONDS for when, who in self._sent)
            if theirs >= MAX_PER_PERSON_PER_HOUR:
                raise TooManyTries(
                    f"You can send {MAX_PER_PERSON_PER_HOUR} messages an hour. This one was not sent. Try again later."
                )
            if len(self._sent) >= MAX_PER_DAY:
                raise TooManyTries("Too many messages were sent from here today. This one was not. Try again tomorrow.")
            self._sent.append((now, person_id))


@dataclass(frozen=True)
class HelpDesk:
    mailer: Mailer
    email: str
    answer_time: str = ""
    limit: SendLimit = field(default_factory=SendLimit)

    def send(
        self,
        person_id: int,
        kind: AskedKind,
        text: str,
        answer_to: str,
        page: str,
        version: str,
        last_error: str,
    ) -> bool:
        """``answer_to`` is "" for an idea nobody has to answer. Answers whether it was sent.
        ``person_id`` is only for the limit, and not sent."""
        self.limit.count(person_id)
        mail = "\n".join(
            (
                text,
                "",
                f"Answer to: {answer_to or 'nobody'}",
                f"Page: {page}",
                f"Version: {version}",
                f"Last error: {last_error or NO_ERROR}",
            )
        )
        return self.mailer.send_or_log(self.email, SUBJECTS[kind], mail, reply_to=answer_to)
