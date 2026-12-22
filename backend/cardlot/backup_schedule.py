"""Backs up the books in the background while the app runs.

CARDLOT runs on a computer that is switched off at night, so a fixed time such as 3 AM would be missed. Instead it looks
when the app starts, and then every hour, whether the newest good backup is more than a day old. What goes wrong shows
under the bell.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session, sessionmaker

from .db import session_scope
from .errors import BookkeepingError
from .services import backups, notifications
from .services.backups import BackupPlan

CHECK_EVERY_SECONDS = 60 * 60
TOO_LONG_WITHOUT_BACKUP = timedelta(days=2)

logger = logging.getLogger(__name__)


def keep_backed_up(plan: BackupPlan, session_factory: sessionmaker[Session], stop: threading.Event) -> None:
    """Runs in its own thread until ``stop`` is set. One failed round must not end the backups, so it is logged."""
    while not stop.is_set():
        try:
            back_up_if_due(plan, session_factory)
        except Exception:
            logger.exception("The backup check failed; trying again in %s seconds.", CHECK_EVERY_SECONDS)
        stop.wait(CHECK_EVERY_SECONDS)


def back_up_if_due(plan: BackupPlan, session_factory: sessionmaker[Session]) -> None:
    if backups.is_due(plan):
        back_up_now(plan, session_factory)
    else:
        _copy_to_second_folder(plan, session_factory)  # it may have failed when the backup was made


def back_up_now(plan: BackupPlan, session_factory: sessionmaker[Session]) -> list[str]:
    """Make a backup and its second copy. Returns what went wrong, which is under the bell by then too.

    A failed backup doesn't hold up the second folder: an earlier one may still have to go there."""
    problem = _problem_with(backups.back_up, plan)
    if problem:
        newest = backups.newest_good(plan.backups_dir)
        last_worked = newest.made_at if newest else None
        _warn(session_factory, _failed_title(last_worked), problem, last_worked)
    return [found for found in (problem, _copy_to_second_folder(plan, session_factory)) if found]


def copy_to_second_folder_now(plan: BackupPlan, session_factory: sessionmaker[Session]) -> str:
    """Right after a second folder is picked (#256): what went wrong, or nothing."""
    return _copy_to_second_folder(plan, session_factory)


def _copy_to_second_folder(plan: BackupPlan, session_factory: sessionmaker[Session]) -> str:
    problem = _problem_with(backups.copy_to_second_folder, plan)
    if problem:
        title = "The backups are only on this computer"
        _warn(session_factory, title, problem, backups.second_copy_last_worked(plan))
    return problem


def _problem_with(step: Callable[[BackupPlan], object], plan: BackupPlan) -> str:
    """Run one step. Returns what went wrong in plain words, or nothing."""
    try:
        step(plan)
    except BookkeepingError as problem:
        logger.error("%s", problem)
        return str(problem)
    except Exception:
        logger.exception("The backup failed.")
        return "Something unexpected went wrong. The server window shows the details."
    return ""


def _failed_title(last_worked: datetime | None) -> str:
    if last_worked is None:
        return "The books have never been backed up"
    if datetime.now(UTC) - last_worked > TOO_LONG_WITHOUT_BACKUP:
        return "The books have had no backup for more than 2 days"
    return "The backup of the books failed"


def _warn(session_factory: sessionmaker[Session], title: str, problem: str, last_worked: datetime | None) -> None:
    with session_scope(session_factory) as session:
        body = f"{problem} CARDLOT tries again every hour while it is running."
        notifications.backup_failed(session, title, body, last_worked)
