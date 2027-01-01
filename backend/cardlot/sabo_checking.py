"""Sabo looks at what it watches when the app starts and about once an hour after that (issue 202), in its own
thread like the bank check. It only reads the books; one failed look is logged and the next one tries again."""

from __future__ import annotations

import logging
import threading
from datetime import UTC, datetime

from sqlalchemy.orm import Session, sessionmaker

from .db import session_scope
from .services import (
    achievements,
    business,
    calendar_events,
    connections,
    document_expiry,
    renewal_costs,
    sabo_watches,
    todos,
)

CHECK_EVERY_SECONDS = 60 * 60

logger = logging.getLogger(__name__)


def keep_watching(session_factory: sessionmaker[Session], stop: threading.Event) -> None:
    """Runs until ``stop`` is set."""
    while not stop.is_set():
        try:
            with session_scope(session_factory) as session:
                sabo_watches.run_checks(session, business.today(session))
                achievements.announce(session, business.today(session))
        except Exception:
            logger.exception("Sabo's check failed; trying again in %s seconds.", CHECK_EVERY_SECONDS)
        stop.wait(CHECK_EVERY_SECONDS)


REMIND_EVERY_SECONDS = 60


def keep_reminding(session_factory: sessionmaker[Session], stop: threading.Event) -> None:
    """Calendar reminders (#150), overdue to-dos (#149), papers that expire (#234) and bank files (#463), once a
    minute. One that came due while the app was off shows at the next start."""
    while not stop.is_set():
        try:
            with session_scope(session_factory) as session:
                now = datetime.now(UTC)
                calendar_events.announce_reminders(session, now)
                today = business.today(session, now)
                todos.announce_overdue(session, today)
                document_expiry.announce_expiring(session, today)
                renewal_costs.ask_about_unpaid(session, today)
                connections.remind_of_bank_file(session, today)
        except Exception:
            logger.exception("Reminders failed; trying again in a minute.")
        stop.wait(REMIND_EVERY_SECONDS)
