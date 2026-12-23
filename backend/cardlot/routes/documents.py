"""The company's papers (#151): /api/documents. Every partner may do everything; the accountant's login only reads,
and only two folders. The rules are in services/documents.py."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Form, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import Document, User
from ..services import documents

router = APIRouter(prefix="/api/documents", tags=["documents"])

# A document never runs or shows inside CARDLOT, and the browser keeps no copy for the next person who signs in.
DOWNLOAD_HEADERS = {"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"}


class VersionOut(BaseModel):
    id: int
    name: str
    folder: str
    size: int
    content_type: str
    uploaded_by: str
    uploaded_at: datetime
    url: str

    @classmethod
    def of(cls, document: Document) -> VersionOut:
        return cls(**_shared_fields(document))


class DocumentOut(VersionOut):
    deleted_by: str
    deleted_at: datetime | None
    earlier_versions: list[VersionOut]

    @classmethod
    def of(cls, document: Document) -> DocumentOut:
        return cls(
            **_shared_fields(document),
            deleted_by=_shown_name(document.deleted_by),
            deleted_at=document.deleted_at,
            earlier_versions=[VersionOut.of(each) for each in documents.earlier_versions(document)],
        )


class DocumentListOut(BaseModel):
    """``folders`` are the ones this login may see, in the order to show them."""

    folders: list[str]
    documents: list[DocumentOut]


class DocumentChange(BaseModel):
    """Only what is sent changes."""

    name: str | None = None
    folder: str | None = None


def _shared_fields(document: Document) -> dict:
    return {
        "id": document.id,
        "name": document.name,
        "folder": document.folder,
        "size": document.size,
        "content_type": document.content_type,
        "uploaded_by": _shown_name(document.uploaded_by),
        "uploaded_at": document.uploaded_at,
        "url": f"/api/documents/{document.id}/file",
    }


def _shown_name(user: User | None) -> str:
    return (user.display_name or user.username) if user else ""


async def _read(file: UploadFile) -> bytes:
    """One byte past the limit is enough to see that a file is too big."""
    return await file.read(documents.MAX_DOCUMENT_BYTES + 1)


@router.get("")
def list_documents(
    session: DbSession, user: CurrentUser, folder: str = "", search: str = "", deleted: bool = False
) -> DocumentListOut:
    """The newest version of each, with the earlier ones under it. ``deleted`` lists the deleted ones instead."""
    found = documents.documents(session, user, folder=folder, search=search, deleted=deleted)
    return DocumentListOut(
        folders=list(documents.folders_for(user)), documents=[DocumentOut.of(each) for each in found]
    )


@router.post("", status_code=201)
async def add_document(
    file: UploadFile, folder: Annotated[str, Form()], request: Request, session: DbSession, user: CurrentUser
) -> DocumentOut:
    """One PDF, picture, Word, Excel, CSV or ZIP file, up to 50 MB."""
    data = await _read(file)
    document = documents.save_document(session, user, folder, file.filename or "", data, request.app.state.files_dir)
    session.commit()
    return DocumentOut.of(document)


@router.get("/{document_id}/file")
def document_file(document_id: int, request: Request, session: DbSession, user: CurrentUser) -> FileResponse:
    """Any version, always as a download. Send the sign-in token like any other call."""
    document = documents.document_to_open(session, user, document_id)
    path = documents.document_path(document, request.app.state.files_dir)
    return FileResponse(
        path,
        media_type=document.content_type,
        filename=document.name,
        content_disposition_type="attachment",
        headers=DOWNLOAD_HEADERS,
    )


@router.post("/{document_id}/versions", status_code=201)
async def add_version(
    document_id: int, file: UploadFile, request: Request, session: DbSession, user: CurrentUser
) -> DocumentOut:
    """Takes the document's place, under a new id. The one before is listed under ``earlier_versions``."""
    data = await _read(file)
    files_dir = request.app.state.files_dir
    document = documents.add_version(session, user, document_id, file.filename or "", data, files_dir)
    session.commit()
    return DocumentOut.of(document)


@router.patch("/{document_id}")
def change_document(document_id: int, body: DocumentChange, session: DbSession, user: CurrentUser) -> DocumentOut:
    """Rename it, move it to another folder, or both."""
    document = documents.document_to_open(session, user, document_id)
    if body.name is not None:
        documents.rename_document(session, user, document_id, body.name)
    if body.folder is not None:
        documents.move_document(session, user, document_id, body.folder)
    session.commit()
    return DocumentOut.of(document)


@router.delete("/{document_id}")
def delete_document(document_id: int, session: DbSession, user: CurrentUser) -> DocumentOut:
    document = documents.delete_document(session, user, document_id)
    session.commit()
    return DocumentOut.of(document)


@router.post("/{document_id}/restore")
def restore_document(document_id: int, session: DbSession, user: CurrentUser) -> DocumentOut:
    document = documents.restore_document(session, user, document_id)
    session.commit()
    return DocumentOut.of(document)
