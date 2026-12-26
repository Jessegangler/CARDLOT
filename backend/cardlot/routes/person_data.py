"""Settings › Backups, "Delete a person's data" (#446): /api/person-data. For the owner only. The name is sent in the
body, never in the address, so that it stays out of the server's log."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..services import person_data
from ..services.person_data import Found

router = APIRouter(prefix="/api/person-data", tags=["backups"])


class NameIn(BaseModel):
    name: str = Field(max_length=160)


class DeleteIn(NameIn):
    keys: list[str] = Field(min_length=1, description="The ``key`` of each place that was ticked.")


class DeletedOut(BaseModel):
    changed: int
    left: Found


@router.post("/find")
def find(body: NameIn, request: Request, session: DbSession, user: CurrentUser) -> Found:
    """Changes nothing. ``sure`` places can be ticked for the person; the others may be a player's name on a card."""
    return person_data.find(session, user, body.name, request.app.state.files_dir)


@router.post("/delete")
def delete(body: DeleteIn, request: Request, session: DbSession, user: CurrentUser) -> DeletedOut:
    """``left`` is where the name still is: what wasn't ticked."""
    files_dir, maker = request.app.state.files_dir, request.app.state.download_maker
    if maker is not None and maker.status(user).making:
        raise BookkeepingError('"Download everything" is making a file with the name in it. Try again in a minute.')
    keys = set(body.keys)
    changed = person_data.delete_from_books(session, user, body.name, keys)
    session.commit()
    changed += person_data.delete_from_files(body.name, keys, files_dir)
    if maker is not None:
        maker.delete_made()
    return DeletedOut(changed=changed, left=person_data.find(session, user, body.name, files_dir))
