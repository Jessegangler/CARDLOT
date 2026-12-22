"""Checks the connected banks in the background while the app runs, and warns when a bank's transactions stop coming.

Plaid can announce new transactions with a webhook, but only to a public web address. CARDLOT runs on Jesse's own
computer, so until it moves online (issue #81) it asks instead. Plaid itself looks at the bank only one to four times
a day (https://plaid.com/docs/transactions/webhooks/), so asking more often than every few hours brings nothing new.
"""

from __future__ import annotations

import logging
import threading

from sqlalchemy.orm import Session, sessionmaker

from .db import session_scope
from .plaid import PlaidClient
from .services import bank_connections, show_money

CHECK_EVERY_SECONDS = 4 * 60 * 60

logger = logging.getLogger(__name__)


def poll_banks(session_factory: sessionmaker[Session], plaid: PlaidClient | None, stop: threading.Event) -> None:
    """Runs in its own thread until ``stop`` is set. One failed round must not end the feed, so it is logged.

    It also runs without Plaid keys (``plaid`` is None): a bank connected earlier would otherwise go quiet unnoticed."""
    while not stop.is_set():
        try:
            with session_scope(session_factory) as session:
                bank_connections.check_all(session, plaid)
                show_money.notice_missing_money(session)
        except Exception:
            logger.exception("The bank check failed; trying again in %s seconds.", CHECK_EVERY_SECONDS)
        stop.wait(CHECK_EVERY_SECONDS)
