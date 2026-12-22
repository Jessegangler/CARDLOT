"""Backs up the books in the background while the app runs.

CARDLOT runs on a computer that is switched off at night, so a fixed time such as 3 AM would be missed. Instead it looks
when the app starts, and then every hour, whether the newest good backup is more than a day old.
"""

from __future__ import annotations

import logging
import threading

from .errors import BookkeepingError
from .services import backups
from .services.backups import BackupPlan

CHECK_EVERY_SECONDS = 60 * 60

logger = logging.getLogger(__name__)


def keep_backed_up(plan: BackupPlan, stop: threading.Event) -> None:
    """Runs in its own thread until ``stop`` is set. One failed round must not end the backups, so it is logged."""
    while not stop.is_set():
        try:
            back_up_if_due(plan)
        except Exception:
            logger.exception("The backup failed; trying again in %s seconds.", CHECK_EVERY_SECONDS)
        stop.wait(CHECK_EVERY_SECONDS)


def back_up_if_due(plan: BackupPlan) -> None:
    """A failed backup doesn't hold up the second folder: an earlier one may still have to go there."""
    try:
        if backups.is_due(plan):
            backups.back_up(plan)
    except BookkeepingError as problem:
        logger.error("%s", problem)
    try:
        backups.copy_to_second_folder(plan)
    except BookkeepingError as problem:
        logger.error("%s", problem)
