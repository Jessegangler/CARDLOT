"""The "Update CARDLOT" button (#257): /api/update. The server only checks and starts cardlot/updater.py, which closes
CARDLOT, updates it and opens it again. Nothing the browser sends picks what is put in."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..deps import CurrentUser, DbSession, on_this_pc
from ..errors import BookkeepingError
from ..permissions import Permission, may, require
from ..services import backups, restore_pending, update_note
from ..services.update_note import DONE, NOTE_FILE
from ..services.update_steps import UpdateFailed, UpdateStopped
from ..updater import this_pc

router = APIRouter(prefix="/api/update", tags=["update"])

NEVER_STARTED = (
    "The update didn't start, or stopped without a word. Close both CARDLOT windows and start CARDLOT again."
)


class UpdateOut(BaseModel):
    """``state``: "starting", "running" (with its ``step``) or "done" (with ``updated`` and a ``message``)."""

    state: str
    step: str = ""
    updated: bool = False
    message: str = ""


@router.get("")
def how_it_goes(request: Request, user: CurrentUser) -> UpdateOut | None:
    """The update under way, or how the last one ended until someone has read it. Null when there is nothing to say."""
    if not may(user, Permission.UPDATE) or request.app.state.practice_copy:
        return None
    file = _note_file()
    note = update_note.read(file) if file else None
    if note is None:
        return None
    if note.state != DONE and not note.under_way:
        return UpdateOut(state=DONE, message=NEVER_STARTED)
    return UpdateOut(state=note.state, step=note.step, updated=note.updated, message=note.message)


@router.post("")
def update_cardlot(request: Request, session: DbSession, user: CurrentUser) -> UpdateOut:
    """Check everything that can say no while CARDLOT is still open, then start the update."""
    require(user, "update CARDLOT", Permission.UPDATE)
    if request.app.state.restart is not None:
        raise BookkeepingError("An online CARDLOT is updated on its server, not from the browser.")
    on_this_pc(request, "Updating")
    if request.app.state.practice_copy:
        raise BookkeepingError("This is the practice copy. Close it, and update from CARDLOT itself.")
    updater = this_pc()
    try:
        file = updater.git_dir() / NOTE_FILE
        note = update_note.read(file)
        if note is not None and note.under_way:
            raise BookkeepingError("An update is under way already.")
        _nothing_going_on(request, session)
        if not updater.machine.opened_by_start_script():
            raise BookkeepingError(
                "CARDLOT can only close and open itself when it was started with start-cardlot on this Windows PC."
            )
        plan = updater.check()
    except (UpdateStopped, UpdateFailed) as stopped:
        raise BookkeepingError(str(stopped)) from stopped
    if plan is None:
        raise BookkeepingError("CARDLOT is already the newest version.")
    try:
        start_transaction(session)  # fails while an import, or anything else, is being saved
    except OperationalError as busy:
        raise BookkeepingError("CARDLOT is saving something, such as an import. Try again in a minute.") from busy
    audit.log(session, user, "app.update", "app", "", plan.new_date)
    session.commit()
    update_note.starting(file)
    try:
        updater.machine.open_updater()
    except OSError as failed:
        update_note.forget(file)
        raise BookkeepingError(f"The update could not be started, so nothing was changed: {failed}") from failed
    return UpdateOut(state=update_note.STARTING, step="Starting…")


@router.delete("")
def read_it(user: CurrentUser) -> dict[str, bool]:
    """Someone has read how the last update ended."""
    require(user, "put this away", Permission.UPDATE)
    file = _note_file()
    note = update_note.read(file) if file else None
    if file and note is not None and not note.under_way:
        update_note.forget(file)
    return {"ok": True}


def _note_file() -> Path | None:
    try:
        return this_pc().git_dir() / NOTE_FILE
    except UpdateFailed:
        return None  # this copy isn't from git, as on a test server


def _nothing_going_on(request: Request, session: Session) -> None:
    waiting = restore_pending.busy_with(session)
    if waiting:
        raise BookkeepingError(f"{waiting} Nothing was changed.")
    plan = request.app.state.backup_plan
    if plan is not None and restore_pending.pending(plan):
        raise BookkeepingError("A backup is waiting to be put back at the next start. Finish or cancel that first.")
    if backups.is_running():
        raise BookkeepingError("A backup is being made. Try again in a minute.")
