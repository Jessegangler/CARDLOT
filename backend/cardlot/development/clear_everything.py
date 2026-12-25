"""DEVELOPMENT TOOLS (#475): clearing the practice copy, always with a checked backup of everything first.

The routes make sure that this is the practice copy (practice_copy.refuse_real_books). Nothing else may call this.
"""

from __future__ import annotations

import enum
import logging
import zipfile
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from .. import audit
from ..db import add_first_rows, start_transaction
from ..errors import BookkeepingError
from ..models import (
    AuthToken,
    Base,
    BusinessRole,
    Invitation,
    KnownDevice,
    PaperAgreement,
    RecoveryCode,
    SecondStep,
    SignInTry,
    User,
)
from ..services import backup_zip
from ..services.backups import BackupPlan
from .clear_inventory import clear_inventory

# Who may sign in, and with which role, is not data to test with: without it, a tester with sign-in on would be locked
# out. What they agreed to stays with them.
KEPT_TABLES = tuple(
    table.__tablename__
    for table in (
        User,
        BusinessRole,
        Invitation,
        AuthToken,
        SignInTry,
        SecondStep,
        RecoveryCode,
        KnownDevice,
        PaperAgreement,
    )
)

logger = logging.getLogger(__name__)


class What(enum.StrEnum):
    CARDS = "cards"
    EVERYTHING = "everything"


@dataclass(frozen=True)
class Cleared:
    backup: str
    files_left: int  # files that could not be deleted, because another program had them open


def clear(session: Session, user: User, plan: BackupPlan, what: What) -> Cleared:
    """Back up, clear and commit. Without a good backup, nothing is cleared."""
    start_transaction(session)  # from here nobody else can save, so the backup holds everything that goes
    backup = _backup_first(plan)
    if what is What.CARDS:
        clear_inventory(session, user)
        session.commit()
        return Cleared(backup.name, files_left=0)
    _empty_every_table(session)
    audit.log(session, user, "everything.clear", "backups", "", backup.name)
    session.commit()
    # Only now: had the commit failed, the books would point to pictures and receipts that are gone.
    return Cleared(backup.name, files_left=_delete_backed_up_files(plan.files_dir, backup))


def _backup_first(plan: BackupPlan) -> Path:
    _refuse_files_from_elsewhere(plan.files_dir)
    try:
        # Every older ZIP is kept, or the fourth clear in a row would throw away the first one's backup.
        return backup_zip.make_zip(plan, keep=backup_zip.zips(plan.backups_dir)).path
    except BookkeepingError as error:
        raise BookkeepingError(f"{error} Nothing was cleared.") from error


def _refuse_files_from_elsewhere(files_dir: Path) -> None:
    """A link in the files folder could lead to the real books' pictures."""
    inside = files_dir.resolve()
    if any(not path.resolve().is_relative_to(inside) for path in files_dir.rglob("*")):
        raise BookkeepingError("The files folder has a link to another folder in it. Nothing was cleared.")


def _empty_every_table(session: Session) -> None:
    # Some tables point to each other. SQLite then checks at the commit that nothing points to a row that is gone.
    session.connection().exec_driver_sql("PRAGMA defer_foreign_keys=ON")
    for table in reversed(Base.metadata.sorted_tables):
        if table.name not in KEPT_TABLES:
            session.execute(delete(table))
    session.execute(update(User).values(picture_name=None))  # the pictures are files, and those go too
    add_first_rows(session)


def _delete_backed_up_files(files_dir: Path, backup: Path) -> int:
    """Delete exactly the files that are in the backup, so one saved in the meantime is never lost."""
    left = 0
    with zipfile.ZipFile(backup) as archive:
        names = [name for name in archive.namelist() if name.startswith(f"{backup_zip.FILES_IN_ZIP}/")]
    for name in names:
        file = files_dir / Path(name).relative_to(backup_zip.FILES_IN_ZIP)
        try:
            file.unlink(missing_ok=True)
        except OSError:
            logger.exception("%s could not be deleted after the practice copy was cleared.", file)
            left += 1
    return left
