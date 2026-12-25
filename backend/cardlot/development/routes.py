"""DEVELOPMENT TOOLS (#258), removed before go-live (see README.md here): POST /api/inventory/clear."""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from fastapi import APIRouter, Request

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..permissions import Permission, require
from ..services.backups import save_backup
from .clear_inventory import clear_inventory

router = APIRouter(prefix="/api/inventory", tags=["testing"])


@router.post("/clear")
def clear(request: Request, session: DbSession, user: CurrentUser) -> dict:
    """Back up the database, then empty the inventory: ``{removed, kept, backup}``, where ``kept`` cards were sold in
    the app. Refused once the sign-in screen is on, which is how the app runs for real."""
    require(user, "empty the inventory", Permission.IMPORT_CARDS)
    state = request.app.state
    if state.sign_in_required:
        raise BookkeepingError("The inventory can only be emptied while testing, with the sign-in screen off.")
    if state.backups_dir is None:
        raise BookkeepingError("There is no backups folder, so the inventory was not emptied.")
    # The path itself, not the address written out: SQLAlchemy writes C:\ as C%3A%5C there, which is no folder at all.
    backup = save_backup(Path(session.get_bind().url.database), state.backups_dir)
    cleared = clear_inventory(session, user)
    session.commit()
    return asdict(cleared) | {"backup": backup.name}
