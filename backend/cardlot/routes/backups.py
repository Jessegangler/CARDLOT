"""Settings > Backups: /api/backups. For the approver only, because a backup holds all of the books."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..backup_schedule import back_up_now
from ..deps import CurrentUser
from ..errors import BookkeepingError, NotFound
from ..services import backups
from ..services.backups import BackupPlan
from ..services.ledger import require_approver

router = APIRouter(prefix="/api/backups", tags=["backups"])


class BackupOut(BaseModel):
    name: str
    made_at: datetime
    size_bytes: int
    passed_check: bool
    in_second_folder: bool


class BackupsOut(BaseModel):
    second_folder: str | None
    second_folder_found: bool
    backups: list[BackupOut]


class BackedUpOut(BackupsOut):
    problems: list[str]


def approvers_plan(request: Request, user: CurrentUser) -> BackupPlan:
    require_approver(user, "see, make and download backups")
    plan = request.app.state.backup_plan
    if plan is None:
        raise BookkeepingError("This server does not make its own backups. Back up PostgreSQL with pg_dump.")
    return plan


ApproversPlan = Annotated[BackupPlan, Depends(approvers_plan)]


@router.get("")
def list_backups(plan: ApproversPlan) -> BackupsOut:
    return BackupsOut(
        second_folder=str(plan.second_dir) if plan.second_dir else None,
        second_folder_found=plan.second_dir is not None and plan.second_dir.is_dir(),
        backups=_listed(plan),
    )


@router.post("")
def make_backup(plan: ApproversPlan, request: Request) -> BackedUpOut:
    """Back up now. ``problems`` says in plain words what went wrong, if anything did."""
    problems = back_up_now(plan, request.app.state.session_factory)
    return BackedUpOut(**list_backups(plan).model_dump(), problems=problems)


@router.get("/{name}/download")
def download(name: str, plan: ApproversPlan) -> FileResponse:
    """The database of one backup. Only a name from the list is accepted, so nobody can ask for another file."""
    found = next((backup for backup in backups.all_copies(plan.backups_dir) if backup.path.name == name), None)
    if found is None:
        raise NotFound("There is no backup with that name.")
    return FileResponse(found.path, media_type="application/vnd.sqlite3", filename=name)


def _listed(plan: BackupPlan) -> list[BackupOut]:
    in_second = {backup.path.name for backup in backups.good_backups(plan.second_dir)} if plan.second_dir else set()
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
