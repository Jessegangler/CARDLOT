"""Settings › Backups, "Download everything" (#446): /api/download-everything. For the owner only."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..services.download_everything import DownloadMaker, Status

router = APIRouter(prefix="/api/download-everything", tags=["backups"])


def _maker(request: Request) -> DownloadMaker:
    maker = request.app.state.download_maker
    if maker is None:
        raise BookkeepingError("This server has no folder to make the file in.")
    return maker


Maker = Annotated[DownloadMaker, Depends(_maker)]


@router.get("")
def get_status(maker: Maker, user: CurrentUser) -> Status:
    """``making`` while it is made, ``problem`` when the last try failed, and the ``download`` that is ready."""
    return maker.status(user)


@router.post("")
def start(maker: Maker, session: DbSession, user: CurrentUser) -> Status:
    """Starts making it, and answers at once."""
    maker.start(session, user)
    return maker.status(user)


@router.get("/{name}")
def download(name: str, maker: Maker, session: DbSession, user: CurrentUser) -> FileResponse:
    path = maker.file(session, user, name)
    session.commit()
    return FileResponse(path, media_type="application/zip", filename=name)
