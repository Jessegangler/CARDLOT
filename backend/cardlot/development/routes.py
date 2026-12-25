"""DEVELOPMENT TOOLS (#475): Settings › Beta testing, /api/beta-testing. Only in the practice copy.

Every route here first makes sure that this is the practice copy, whatever the sign-in setting. That is on the router,
so a route added later has it by itself.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, select

from ..deps import CurrentUser, DbSession
from ..models import Card, InventoryImport, JournalEntry, Sale
from ..permissions import Permission, require
from ..practice_copy import refuse_real_books
from ..services import backup_zip
from ..services.backups import BackupPlan, sqlite_path
from . import clear_everything
from .dummy_files import DummyFile, dummy_files, inventory_file


def practice_plan(request: Request, session: DbSession) -> BackupPlan:
    """What a clear backs up and empties, once it is certain that it all belongs to the practice copy."""
    state = request.app.state
    plan: BackupPlan | None = state.backup_plan
    used = (sqlite_path(plan.db_url), plan.files_dir, plan.backups_dir) if plan else (None,)
    refuse_real_books(state.practice_copy, session, *used)
    return plan


def testers_plan(plan: Annotated[BackupPlan, Depends(practice_plan)], user: CurrentUser) -> BackupPlan:
    require(user, "use Beta testing", Permission.ACCOUNT)
    return plan


PracticePlan = Annotated[BackupPlan, Depends(testers_plan)]

router = APIRouter(prefix="/api/beta-testing", tags=["testing"], dependencies=[Depends(testers_plan)])


class InHereOut(BaseModel):
    """``cards`` counts every card of a pile, sold ones too, as the import does. ``newest_backup`` is the newest one
    with everything in it."""

    cards: int
    cost_cents: int
    sales: int
    journal_entries: int
    last_file: str | None
    newest_backup: str | None
    dummy_files: list[DummyFile]


class ClearIn(BaseModel):
    what: clear_everything.What


class ClearedOut(BaseModel):
    backup: str
    files_left: int


@router.get("")
def in_here(session: DbSession, plan: PracticePlan) -> InHereOut:
    totals = (func.coalesce(func.sum(column), 0) for column in (Card.group_count, Card.cost_cents))
    cards, cost_cents = session.execute(select(*totals)).one()
    came_in = (
        select(InventoryImport.file_name)
        .where(InventoryImport.undone_at.is_(None))
        .where(select(Card.id).where(Card.inventory_import_id == InventoryImport.id).exists())
    )
    return InHereOut(
        cards=cards,
        cost_cents=cost_cents,
        sales=session.scalar(select(func.count(Sale.id))),
        journal_entries=session.scalar(select(func.count(JournalEntry.id))),
        last_file=session.scalar(came_in.order_by(InventoryImport.id.desc()).limit(1)),
        newest_backup=next((path.name for path in backup_zip.zips(plan.backups_dir)), None),
        dummy_files=dummy_files(),
    )


@router.get("/dummy-files/{name}/download")
def download_dummy_file(name: str) -> Response:
    file_name, data = inventory_file(name)
    headers = {"Content-Disposition": f'attachment; filename="{file_name}"'}
    return Response(data, media_type="application/octet-stream", headers=headers)


@router.post("/clear")
def clear(body: ClearIn, session: DbSession, user: CurrentUser, plan: PracticePlan) -> ClearedOut:
    """Back up everything, then take out the cards, or everything but the logins."""
    cleared = clear_everything.clear(session, user, plan, body.what)
    return ClearedOut(backup=cleared.backup, files_left=cleared.files_left)
