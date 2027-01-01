"""Sends the emails about urgent news in the background (services/alert_emails.py). Only once email is set up."""

from __future__ import annotations

import logging
import threading
from datetime import UTC, datetime

from sqlalchemy.orm import Session, sessionmaker

from .db import session_scope
from .mailer import Mailer
from .services import alert_emails

LOOK_EVERY_SECONDS = 60

logger = logging.getLogger(__name__)


def keep_mailing(session_factory: sessionmaker[Session], mailer: Mailer, address: str, stop: threading.Event) -> None:
    """Runs until ``stop`` is set."""
    while not stop.is_set():
        try:
            send_due(session_factory, mailer, address, datetime.now(UTC))
        except Exception:
            logger.exception("The emails about urgent news failed; trying again in a minute.")
        stop.wait(LOOK_EVERY_SECONDS)


def send_due(session_factory: sessionmaker[Session], mailer: Mailer, address: str, now: datetime) -> None:
    """The mail service can take long, so nothing is held open in the database meanwhile."""
    with session_scope(session_factory) as session:
        mails = alert_emails.take_due(session, now, address)
    for mail in mails:
        if mailer.send_or_log(mail.to, mail.subject, mail.text):
            with session_scope(session_factory) as session:
                alert_emails.sent(session, mail, now)
