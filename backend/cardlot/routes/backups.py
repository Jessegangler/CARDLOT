"""Settings > Backups: /api/backups. For the approver only, because a backup holds all of the books."""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .. import audit
from ..backup_schedule import back_up_now, copy_to_second_folder_now
from ..deps import CurrentUser, DbSession, on_this_pc
from ..errors import BookkeepingError, NotFound
from ..permissions import Permission, require
from ..services import backup_places, backup_zip, backups, restore_check, restore_pending, restored_cards
from ..services.backups import BackupPlan

router = APIRouter(prefix="/api/backups", tags=["backups"])


class BackupOut(BaseModel):
    name: str
    made_at: datetime
    size_bytes: int
    passed_check: bool
    in_second_folder: bool


class ZipOut(BaseModel):
    """One backup file with everything in it (#256)."""

    name: str
    size_bytes: int
    in_second_folder: bool


class PlaceOut(BaseModel):
    name: str
    kind: str
    path: str


class BackupsOut(BaseModel):
    """``second_folder_from``: "settings" when picked in Settings › Backups, "windows" when set with CARDLOT_BACKUP_DIR,
    or null with no second folder. ``second_copy_last_worked``: when the newest backup last reached it."""

    second_folder: str | None
    second_folder_found: bool
    second_folder_from: str | None = None
    second_copy_last_worked: datetime | None = None
    can_choose_folder: bool = True
    places: list[PlaceOut] = []
    zips: list[ZipOut] = []
    backups: list[BackupOut]


class SecondFolderIn(BaseModel):
    folder: str


class BackedUpOut(BackupsOut):
    problems: list[str]


def approvers_plan(request: Request, user: CurrentUser) -> BackupPlan:
    require(user, "see, make and download backups", Permission.ACCOUNT)
    plan = request.app.state.backup_plan
    if plan is None:
        raise BookkeepingError("This server does not make its own backups. Back up PostgreSQL with pg_dump.")
    return plan


ApproversPlan = Annotated[BackupPlan, Depends(approvers_plan)]


@router.get("")
def list_backups(plan: ApproversPlan) -> BackupsOut:
    second = plan.second_folder
    return BackupsOut(
        second_folder=str(second) if second else None,
        second_folder_found=second is not None and second.is_dir(),
        second_folder_from="settings" if plan.chosen_dir else "windows" if plan.second_dir else None,
        second_copy_last_worked=backups.second_copy_last_worked(plan) if second else None,
        can_choose_folder=plan.choice_allowed,
        places=[PlaceOut(**asdict(place)) for place in backup_places.places()] if plan.choice_allowed else [],
        zips=_zips(plan),
        backups=_listed(plan),
    )


@router.put("/second-folder")
def choose_second_folder(
    body: SecondFolderIn, plan: ApproversPlan, request: Request, session: DbSession, user: CurrentUser
) -> BackedUpOut:
    """Pick where the second copy goes (#256). The newest backup is copied there straight away; ``problems`` says
    what went wrong, if anything did. No restart is needed."""
    folder = backup_places.choose(plan, body.folder)
    audit.log(session, user, "backups.second_folder", "backups", "", str(folder))
    session.commit()
    problem = copy_to_second_folder_now(plan, request.app.state.session_factory)
    return BackedUpOut(**list_backups(plan).model_dump(), problems=[problem] if problem else [])


@router.delete("/second-folder")
def forget_second_folder(plan: ApproversPlan, session: DbSession, user: CurrentUser) -> BackupsOut:
    """Stop using the folder picked in Settings. A folder set with CARDLOT_BACKUP_DIR is used again."""
    backup_places.forget(plan)
    audit.log(session, user, "backups.second_folder", "backups", "", "none picked")
    session.commit()
    return list_backups(plan)


@router.post("")
def make_backup(plan: ApproversPlan, request: Request) -> BackedUpOut:
    """Save a backup now: the daily kind, and one ZIP with everything (#256), also put in the second folder.
    ``problems`` says in plain words what went wrong, if anything did."""
    problems = back_up_now(plan, request.app.state.session_factory)
    try:
        made = backup_zip.make_zip(plan, keep=restore_pending.still_needed(plan))
        if plan.second_folder is not None:
            backup_zip.copy_zip(made, plan.second_folder)
    except BookkeepingError as problem:
        problems.append(str(problem))
    return BackedUpOut(**list_backups(plan).model_dump(), problems=problems)


@router.get("/zips/{name}/download")
def download_zip(name: str, plan: ApproversPlan) -> FileResponse:
    """One backup ZIP, with everything in it. Only a name from the list is accepted."""
    found = next((path for path in backup_zip.zips(plan.backups_dir) if path.name == name), None)
    if found is None:
        raise NotFound("There is no backup file with that name.")
    return FileResponse(found, media_type="application/zip", filename=name)


@router.get("/{name}/download")
def download(name: str, plan: ApproversPlan) -> FileResponse:
    """The database of one backup. Only a name from the list is accepted, so nobody can ask for another file."""
    found = next((backup for backup in backups.all_copies(plan.backups_dir) if backup.path.name == name), None)
    if found is None:
        raise NotFound("There is no backup with that name.")
    return FileResponse(found.path, media_type="application/vnd.sqlite3", filename=name)


def _listed(plan: BackupPlan) -> list[BackupOut]:
    second = plan.second_folder
    in_second = {backup.path.name for backup in backups.good_backups(second)} if second and second.is_dir() else set()
    return [
        BackupOut(
            name=backup.path.name,
            made_at=backup.made_at,
            size_bytes=backup.path.stat().st_size,
            passed_check=backup.checked,
            in_second_folder=backup.path.name in in_second,
        )
        for backup in backups.all_copies(plan.backups_dir)
    ]


def _zips(plan: BackupPlan) -> list[ZipOut]:
    second = plan.second_folder
    in_second = {path.name for path in backup_zip.zips(second)} if second and second.is_dir() else set()
    return [
        ZipOut(name=path.name, size_bytes=path.stat().st_size, in_second_folder=path.name in in_second)
        for path in backup_zip.zips(plan.backups_dir)
    ]


# Restoring from the screen (#263): first only checking, which changes nothing.

UPLOADED_FOLDER = "uploaded"
MAX_UPLOAD_BYTES = 8 * 1024**3
UPLOAD_CHUNK = 1024 * 1024


@router.post("/restore/check")
async def check_uploaded(file: UploadFile, plan: ApproversPlan) -> dict:
    """Check a backup file dropped on the Restore area, and compare it with the books now. Changes nothing. The file
    is kept in the backups folder, under "uploaded", for the restore itself."""
    name = Path(file.filename or "").name
    if not name.lower().endswith((".zip", ".db")):
        raise BookkeepingError("That isn't a CARDLOT backup. Use a CARDLOT-backup ZIP, or a backup's .db file.")
    folder = plan.backups_dir / UPLOADED_FOLDER
    waiting = restore_pending.pending(plan)
    if waiting and Path(waiting.backup).parent == folder:
        raise BookkeepingError(
            "The file dropped before goes back when CARDLOT starts again. Finish or cancel that first."
        )
    folder.mkdir(parents=True, exist_ok=True)
    # Only the newest drop is kept: older ones would fill a small drive with leftovers of up to 8 GB each.
    for older in folder.iterdir():
        if older.is_file():
            older.unlink(missing_ok=True)
    target = folder / name
    written = 0
    with target.open("wb") as copy:
        while chunk := await file.read(UPLOAD_CHUNK):
            written += len(chunk)
            if written > MAX_UPLOAD_BYTES:
                copy.close()
                target.unlink(missing_ok=True)
                raise BookkeepingError("That file is bigger than 8 GB. It isn't a CARDLOT backup.")
            copy.write(chunk)
    try:
        return asdict(restore_check.check(target, backups.sqlite_path(plan.db_url)))
    except Exception:
        target.unlink(missing_ok=True)  # a file that fails the check can't be restored: don't keep it
        raise


@router.get("/{name}/check")
def check_listed(name: str, plan: ApproversPlan) -> dict:
    """Check one of the backups in the list, by its name, and compare it with the books now. Changes nothing."""
    found = next((backup.path for backup in backups.all_copies(plan.backups_dir) if backup.path.name == name), None)
    found = found or next((path for path in backup_zip.zips(plan.backups_dir) if path.name == name), None)
    if found is None:
        raise NotFound("There is no backup with that name.")
    return asdict(restore_check.check(found, backups.sqlite_path(plan.db_url)))


# Restoring from the screen (#263), step 2: the swap itself happens at the next start (services/restore_pending.py).


class RestoreIn(BaseModel):
    name: str = ""  # a backup in the list, or empty for the file dropped last
    confirm: str = ""


class RestoredCardOut(BaseModel):
    """One card to settle: ``what`` happened to it after the backup, in words."""

    id: int
    serial: str
    description: str
    what: str


class RestoreStatusOut(BaseModel):
    pending: str | None  # the backup that goes back at the next start
    restarts_itself: bool = False  # online: that start comes by itself, right after asking
    last: dict | None  # what the last restore did: ok, backup, saved_first, reason, at
    ebay_on_hold: bool
    compared: bool = True  # False when there were no newer books here to compare with, as on a new PC
    cards: list[RestoredCardOut] = []  # to settle before the hold is lifted


def _backup_named(plan: BackupPlan, name: str) -> Path:
    if not name:
        dropped = sorted((plan.backups_dir / UPLOADED_FOLDER).glob("*"))
        if not dropped:
            raise NotFound("Drop a backup file first.")
        return dropped[-1]
    found = next((backup.path for backup in backups.all_copies(plan.backups_dir) if backup.path.name == name), None)
    found = found or next((path for path in backup_zip.zips(plan.backups_dir) if path.name == name), None)
    if found is None:
        raise NotFound("There is no backup with that name.")
    return found


def _may_restore_from_here(request: Request) -> None:
    """On a PC someone has to close and open CARDLOT there. Online it does that itself, so any browser will do."""
    if request.app.state.restart is None:
        on_this_pc(request, "Restoring")


def _restart_after_answering(request: Request, afterwards: BackgroundTasks) -> None:
    if request.app.state.restart is not None:
        afterwards.add_task(request.app.state.restart)


@router.post("/restore")
def ask_to_restore(
    body: RestoreIn,
    plan: ApproversPlan,
    request: Request,
    session: DbSession,
    user: CurrentUser,
    afterwards: BackgroundTasks,
) -> RestoreStatusOut:
    """Saves today first, then restores at the next start. Type RESTORE: an OK button is not enough."""
    _may_restore_from_here(request)
    restore_pending.ask(session, plan, user, _backup_named(plan, body.name), body.confirm)
    session.commit()
    _restart_after_answering(request, afterwards)
    return restore_status(plan, request, session)


@router.post("/restore/undo")
def undo_restore(
    body: RestoreIn,
    plan: ApproversPlan,
    request: Request,
    session: DbSession,
    user: CurrentUser,
    afterwards: BackgroundTasks,
) -> RestoreStatusOut:
    """Puts back the books saved just before the last restore, the same way."""
    _may_restore_from_here(request)
    last = restore_pending.last_done(plan)
    if not last or not last.get("ok") or not last.get("saved_first"):
        raise BookkeepingError("There is no restore to undo.")
    restore_pending.ask(session, plan, user, Path(last["saved_first"]), body.confirm, undo=True)
    session.commit()
    _restart_after_answering(request, afterwards)
    return restore_status(plan, request, session)


@router.delete("/restore")
def cancel_restore(plan: ApproversPlan, request: Request, session: DbSession) -> RestoreStatusOut:
    """Takes back a restore asked for but not done yet."""
    restore_pending.cancel(plan)
    return restore_status(plan, request, session)


@router.get("/restore")
def restore_status(plan: ApproversPlan, request: Request, session: DbSession) -> RestoreStatusOut:
    asked, note = restore_pending.pending(plan), restore_pending.latest_note(session)
    return RestoreStatusOut(
        pending=Path(asked.backup).name if asked else None,
        restarts_itself=request.app.state.restart is not None,
        last=restore_pending.last_done(plan),
        ebay_on_hold=restore_pending.ebay_on_hold(session),
        compared=note is None or note.compared,
        cards=[
            RestoredCardOut(id=row.id, serial=row.serial, description=row.description, what=row.what)
            for row in restored_cards.open_cards(session)
        ],
    )


@router.post("/restore/cards/{row_id}/settle")
def settle_card(
    row_id: int, plan: ApproversPlan, request: Request, session: DbSession, user: CurrentUser
) -> RestoreStatusOut:
    """One card from the list was checked, and the books are right or will be put right."""
    restored_cards.settle(session, user, row_id)
    session.commit()
    return restore_status(plan, request, session)


@router.delete("/restore/ebay-hold")
def lift_ebay_hold(plan: ApproversPlan, request: Request, session: DbSession, user: CurrentUser) -> RestoreStatusOut:
    """After the cards sold, listed or added since the backup are checked: eBay may be used again."""
    restore_pending.lift_ebay_hold(session, user)
    session.commit()
    return restore_status(plan, request, session)
