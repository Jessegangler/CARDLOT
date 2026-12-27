"""Sends what someone asks us from inside CARDLOT to whoever answers (#452), by email. Off until there is a mail service
and an address to send to (config.py).

Only what the screen shows is sent: what they typed, where to answer, the page, the version and which request failed
last. Never an error's own words, which can name a buyer or a price, and nothing from the books."""

from __future__ import annotations

import enum
from dataclasses import dataclass

from .mailer import Mailer


class AskedKind(enum.StrEnum):
    QUESTION = "question"
    IDEA = "idea"


# The same words at the start each time, so a mailbox can sort them.
SUBJECTS = {AskedKind.QUESTION: "CARDLOT question", AskedKind.IDEA: "CARDLOT idea"}
NO_ERROR = "none"


@dataclass(frozen=True)
class HelpDesk:
    mailer: Mailer
    email: str
    answer_time: str = ""

    def send(self, kind: AskedKind, text: str, answer_to: str, page: str, version: str, last_error: str) -> bool:
        """``answer_to`` is "" for an idea nobody has to answer. Answers whether it was sent."""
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
