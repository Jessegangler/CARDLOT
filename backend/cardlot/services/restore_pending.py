"""Restoring from the screen (#263), with the one way there is to restore (``restore.restore``).

The database can't be swapped while CARDLOT has it open, so pressing Restore only asks for it: the books of today are
saved first as a full checked ZIP (if that fails, nothing is asked), and a note is left in the backups folder. The swap
itself happens at the next start, in ``at_start``, before anything opens the database. CARDLOT stays in use until it is
closed, so ``at_start`` saves the books again just before the swap. What happened is kept in a second note for the
screen, with that ZIP, so Undo can put the books back the same way.

After a restore, everything towards eBay waits (``RestoreNote.ebay_hold``), and new cards carry on numbering above
the highest serial ever used (``serial_floor``), because eBay knows serials as Custom Labels.
"""

from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import closing
from dataclasses import asdict, dataclass, replace
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import init_db, make_engine, make_session_factory, session_scope
from ..errors import BookkeepingError
from ..models import CardShow, Notification, RestoreNote, ShowStatus, User, WhatnotShow, utcnow
from . import backup_zip, business, calendar_events, restore, restored_cards, todos
from .backups import BackupPlan, sqlite_path

PENDING = "restore-pending.json"
DONE = "restore-done.json"
CONFIRM_WORD = "RESTORE"

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Asked:
    backup: str
    saved_first: str
    asked_by: str
    asked_at: str
    serial_floor: str
    undo: bool = False  # putting back the books from just before the last restore


def _highest_serial(database: Path) -> str:
    """The highest serial in a database file, read without SQLAlchemy so it works on any copy."""
    if not database.exists():
        return ""
    try:
        with closing(sqlite3.connect(f"{database.resolve().as_uri()}?mode=ro", uri=True)) as books:
            # Ordered by the number, whatever letters this business puts in front of it.
            found = books.execute(
                "SELECT serial FROM cards WHERE serial LIKE '%-______' ORDER BY substr(serial, -6) DESC LIMIT 1"
            ).fetchone()
            floor = ""
            if _has_notes(books):
                row = books.execute(
                    "SELECT serial_floor FROM restore_notes ORDER BY substr(serial_floor, -6) DESC LIMIT 1"
                ).fetchone()
                floor = row[0] if row else ""
    except sqlite3.Error:
        return ""
    return _higher(found[0] if found else "", floor or "")


def _higher(first: str, second: str) -> str:
    """The serial with the higher number, whatever its letters."""
    return max(first, second, key=lambda serial: serial[-6:])


def _has_notes(books: sqlite3.Connection) -> bool:
    query = "SELECT 1 FROM sqlite_master WHERE type='table' AND name='restore_notes'"
    return books.execute(query).fetchone() is not None


def busy_with(session: Session) -> str:
    """Why a restore must wait, or "" when it can go."""
    if session.scalar(select(CardShow.id).where(CardShow.closed_at.is_(None))) is not None:
        return "A card show is open. Close it first."
    if session.scalar(select(WhatnotShow.id).where(WhatnotShow.status == ShowStatus.OPEN)) is not None:
        return "A Whatnot show is waiting for its results. Save them first."
    return ""


def ask(session: Session, plan: BackupPlan, user: User, backup: Path, confirm: str, undo: bool = False) -> Asked:
    """Save today as a checked ZIP, then leave the note that restores ``backup`` at the next start."""
    if confirm.strip() != CONFIRM_WORD:
        raise BookkeepingError(f"Type {CONFIRM_WORD} to restore. Nothing was changed.")
    if not backup.is_file():
        raise BookkeepingError("That backup isn't there any more. Nothing was changed.")
    waiting = busy_with(session)
    if waiting:
        raise BookkeepingError(f"{waiting} Nothing was changed.")
    try:
        saved = backup_zip.make_zip(plan, keep={backup, *still_needed(plan)})
    except Exception as error:  # noqa: BLE001 (any failure here must stop the restore)
        raise BookkeepingError(f"Today's books couldn't be saved first, so nothing was changed: {error}") from error
    asked = Asked(
        backup=str(backup),
        saved_first=str(saved.path),
        asked_by=user.username,
        asked_at=datetime.now(UTC).isoformat(timespec="seconds"),
        serial_floor=_highest_serial(sqlite_path(plan.db_url)),
        undo=undo,
    )
    (plan.backups_dir / PENDING).write_text(json.dumps(asdict(asked)), encoding="utf-8")
    audit.log(session, user, "backup.restore_asked", "backups", "", backup.name)
    return asked


def pending(plan: BackupPlan) -> Asked | None:
    try:
        return Asked(**json.loads((plan.backups_dir / PENDING).read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        return None


def still_needed(plan: BackupPlan) -> set[Path]:
    """The files that must not be cleared out: the backup waiting for the next start, and the books that Undo of the
    last restore puts back."""
    asked, last = pending(plan), last_done(plan) or {}
    return {Path(file) for file in (asked.backup if asked else "", last.get("saved_first")) if file}


def cancel(plan: BackupPlan) -> None:
    (plan.backups_dir / PENDING).unlink(missing_ok=True)


def last_done(plan: BackupPlan) -> dict | None:
    """What the last restore did, for the screen: ok, backup, saved_first, reason, at."""
    try:
        return json.loads((plan.backups_dir / DONE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def at_start(plan: BackupPlan | None) -> None:
    """At start, before anything opens the database: put back the backup that was asked for. If it fails, the books
    stay as they were (``restore.restore`` swaps in one step) and the note says why."""
    if plan is None:
        return
    asked = pending(plan)
    if asked is None:
        return
    (plan.backups_dir / PENDING).unlink(missing_ok=True)
    done = {"at": datetime.now(UTC).isoformat(timespec="seconds"), "backup": Path(asked.backup).name}
    try:
        asked = _saved_again(plan, asked)
        restore.restore(plan, Path(asked.backup))
        _note(plan, asked)
        done |= {"ok": True, "saved_first": asked.saved_first, "reason": ""}
    except Exception as error:  # noqa: BLE001 (whatever went wrong, the screen has to say it)
        done |= {"ok": False, "saved_first": "", "reason": str(error)}
    (plan.backups_dir / DONE).write_text(json.dumps(done), encoding="utf-8")


def _saved_again(plan: BackupPlan, asked: Asked) -> Asked:
    """What was entered or sold after Restore was pressed is only in the books now: save them once more, so the list
    of cards and Undo have it. If they can't be saved, the restore doesn't happen."""
    database = sqlite_path(plan.db_url)
    if not database.exists():
        return asked
    saved = backup_zip.make_zip(plan, keep={Path(asked.backup)})
    floor = _higher(asked.serial_floor, _highest_serial(database))
    return replace(asked, saved_first=str(saved.path), serial_floor=floor)


def restore_from_command_line(plan: BackupPlan, backup: Path) -> restore.Restored:
    """Restore with CARDLOT closed (``manage restore``), with the same eBay hold, serial floor and list of cards as a
    restore from the screen."""
    floor = _highest_serial(sqlite_path(plan.db_url))
    try:
        saved = str(backup_zip.make_zip(plan, keep={backup, *still_needed(plan)}).path)
    except Exception:  # noqa: BLE001 (books too damaged to back up are a reason to restore, not to stop)
        saved = ""
    restored = restore.restore(plan, backup)
    # Undo belongs to the last restore from the screen, and these books no longer come from that one.
    (plan.backups_dir / DONE).unlink(missing_ok=True)
    asked = Asked(
        backup=str(backup),
        # Without a ZIP there is nothing to compare with, and the screen then asks to check the cards by hand.
        saved_first=saved or str(restored.saved_first or ""),
        asked_by="command line",
        asked_at=datetime.now(UTC).isoformat(timespec="seconds"),
        serial_floor=floor,
    )
    _note(plan, asked)
    return restored


def _note(plan: BackupPlan, asked: Asked) -> None:
    engine = make_engine(plan.db_url)
    try:
        init_db(engine)  # an older backup gets the newest columns
        with session_scope(make_session_factory(engine)) as session:
            floor = _higher(asked.serial_floor, _highest_serial(sqlite_path(plan.db_url)))
            note = RestoreNote(
                backup_name=Path(asked.backup).name,
                saved_first=asked.saved_first,
                asked_by=asked.asked_by,
                serial_floor=floor,
            )
            session.add(note)
            session.flush()
            _say_nothing_old(session)
        # On its own: the books are back already, and a list that can't be made must not look like a failed restore.
        # Then the note says nothing was compared, and the screen asks to check by hand.
        try:
            with session_scope(make_session_factory(engine)) as session:
                restored_cards.compare(session, latest_note(session), Path(asked.saved_first), undo=asked.undo)
        except Exception:
            logger.exception("The cards could not be compared with the books from before the restore.")
    finally:
        engine.dispose()


def _say_nothing_old(session: Session) -> None:
    """Reminders and overdue to-dos from between the backup and now were said already, so they are marked as said
    without ringing again."""
    now = datetime.now(UTC)
    newest = session.scalar(select(func.max(Notification.id))) or 0
    calendar_events.announce_reminders(session, now)
    todos.announce_overdue(session, business.today(session, now))
    session.execute(delete(Notification).where(Notification.id > newest))


def latest_note(session: Session) -> RestoreNote | None:
    return session.scalar(select(RestoreNote).order_by(RestoreNote.id.desc()))


def ebay_on_hold(session: Session) -> bool:
    note = latest_note(session)
    return note is not None and note.ebay_hold


def check_ebay_allowed(session: Session) -> None:
    """Call before anything goes to eBay. After a restore, the world outside didn't go back: list, end, reprice
    nothing until someone has caught up with eBay's orders and listings and lifted the hold."""
    if ebay_on_hold(session):
        raise BookkeepingError(
            "Catching up with eBay after a restore: nothing goes to eBay until the approver has checked the cards "
            "sold, listed or added since the backup and lifted the hold in Settings › Backups."
        )


def lift_ebay_hold(session: Session, user: User) -> None:
    note = latest_note(session)
    if note is None or not note.ebay_hold:
        raise BookkeepingError("Nothing towards eBay is on hold.")
    left = len(restored_cards.open_cards(session))
    if left:
        raise BookkeepingError(f"{left} {'card' if left == 1 else 'cards'} on the list still to settle first.")
    note.ebay_hold, note.hold_lifted_at, note.hold_lifted_by = False, utcnow(), user.username
    audit.log(session, user, "backup.ebay_hold_lifted", "backups", "", note.backup_name)
    session.flush()


def serial_floor(session: Session) -> str:
    note = latest_note(session)
    return note.serial_floor if note else ""
