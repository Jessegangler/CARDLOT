"""Checks the connected banks in the background while the app runs.

Plaid can announce new transactions with a webhook, but only to a public web address. CARDLOT runs on Jesse's own
computer, so it asks instead. Asking is free, and Plaid itself looks at the bank only a few times a day.
"""

from __future__ import annotations

import logging
import threading

from sqlalchemy.orm import Session, sessionmaker

from .db import session_scope
from .plaid import PlaidClient
from .services import bank_connections

CHECK_EVERY_SECONDS = 5 * 60

logger = logging.getLogger(__name__)


def poll_banks(session_factory: sessionmaker[Session], plaid: PlaidClient, stop: threading.Event) -> None:
    """Runs in its own thread until ``stop`` is set. One failed check must not end the feed, so it is logged."""
    while not stop.is_set():
        try:
            with session_scope(session_factory) as session:
                bank_connections.sync_all(session, plaid)
        except Exception:
            logger.exception("The bank check failed; trying again in %s seconds.", CHECK_EVERY_SECONDS)
        stop.wait(CHECK_EVERY_SECONDS)
