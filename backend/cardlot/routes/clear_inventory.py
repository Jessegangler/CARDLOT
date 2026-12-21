"""FOR TESTING ONLY, to be removed before go-live (issue 92): POST /api/inventory/clear."""

from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter, Request

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..services.backups import save_backup
from ..services.clear_inventory import clear_inventory
from ..services.ledger import require_approver

router = APIRouter(prefix="/api/inventory", tags=["testing"])


@router.post("/clear")
def clear(request: Request, session: DbSession, user: CurrentUser) -> dict:
    """Back up the database, then empty the inventory: ``{removed, kept, backup}``, where ``kept`` cards were sold in
    the app. Refused once the sign-in screen is on, which is how the app runs for real."""
    require_approver(user, "empty the inventory")
    state = request.app.state
    if state.sign_in_required:
        raise BookkeepingError("The inventory can only be emptied while testing, with the sign-in screen off.")
    if state.backups_dir is None:
        raise BookkeepingError("There is no backups folder, so the inventory was not emptied.")
    backup = save_backup(session.get_bind().url.render_as_string(hide_password=False), state.backups_dir)
    cleared = clear_inventory(session, user)
    session.commit()
    return asdict(cleared) | {"backup": backup.name}
