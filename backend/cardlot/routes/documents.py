"""The company's papers (#151): /api/documents. Every partner may do everything; the accountant's login only reads,
and only two folders. The rules are in services/documents.py."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Form, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import Document, User
from ..services import business, document_expiry, documents
from ..services.document_expiry import Expiry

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
    expires_on: date | None
    renewal_cost_cents: int | None

    @classmethod
    def of(cls, document: Document) -> VersionOut:
        return cls(**_shared_fields(document))


class DocumentOut(VersionOut):
    deleted_by: str
    deleted_at: datetime | None
    days_left: int | None
    """Until it expires, below zero once it has."""
    renews_every_months: int | None
    renew_at: str
    next_expires_on: date | None
    """The date to suggest when renewing it."""
    earlier_versions: list[VersionOut]

    @classmethod
    def of(cls, document: Document, today: date) -> DocumentOut:
        return cls(
            **_shared_fields(document),
            deleted_by=_shown_name(document.deleted_by),
            deleted_at=document.deleted_at,
            days_left=document_expiry.days_left(document, today),
            renews_every_months=document.renews_every_months,
            renew_at=document.renew_at,
            next_expires_on=document_expiry.next_expiry(document, today),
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


class ExpiryIn(BaseModel):
    """All of it, as the form shows it. No date takes the rest away too."""

    expires_on: date | None = None
    renews_every_months: int | None = None
    renewal_cost_cents: int | None = None
    renew_at: str = ""


def _expiry_form(
    expires_on: Annotated[date | None, Form()] = None,
    renews_every_months: Annotated[int | None, Form()] = None,
    renewal_cost_cents: Annotated[int | None, Form()] = None,
    renew_at: Annotated[str, Form()] = "",
) -> Expiry:
    return Expiry(expires_on, renews_every_months, renewal_cost_cents, renew_at)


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
        "expires_on": document.expires_on,
        "renewal_cost_cents": document.renewal_cost_cents,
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
        folders=list(documents.folders_for(user)),
        documents=[DocumentOut.of(each, business.today(session)) for each in found],
    )


@router.get("/expiring")
def list_expiring(session: DbSession, user: CurrentUser) -> list[DocumentOut]:
    """Every paper with an expiration date, the first to run out first (#234)."""
    return [DocumentOut.of(each, business.today(session)) for each in document_expiry.papers_that_expire(session, user)]


@router.post("", status_code=201)
async def add_document(
    file: UploadFile,
    folder: Annotated[str, Form()],
    expiry: Annotated[Expiry, Depends(_expiry_form)],
    request: Request,
    session: DbSession,
    user: CurrentUser,
) -> DocumentOut:
    """One PDF, picture, Word, Excel, CSV or ZIP file, up to 50 MB. When it expires is optional."""
    data = await _read(file)
    document_expiry.checked(expiry)  # before the file is kept
    document = documents.save_document(session, user, folder, file.filename or "", data, request.app.state.files_dir)
    document_expiry.set_expiry(session, user, document.id, expiry)
    session.commit()
    return DocumentOut.of(document, business.today(session))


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
    return DocumentOut.of(document, business.today(session))


@router.post("/{document_id}/renew", status_code=201)
async def renew_document(
    document_id: int,
    file: UploadFile,
    expires_on: Annotated[date, Form()],
    cost_cents: Annotated[int, Form()],
    request: Request,
    session: DbSession,
    user: CurrentUser,
) -> DocumentOut:
    """A new version with a new date and what renewing cost this time. The cost isn't put in the books."""
    data = await _read(file)
    files_dir = request.app.state.files_dir
    document = document_expiry.renew(
        session, user, document_id, expires_on, cost_cents, file.filename or "", data, files_dir
    )
    session.commit()
    return DocumentOut.of(document, business.today(session))


@router.put("/{document_id}/expiry")
def set_expiry(document_id: int, body: ExpiryIn, session: DbSession, user: CurrentUser) -> DocumentOut:
    """Adds, changes or removes when it expires."""
    document = document_expiry.set_expiry(session, user, document_id, Expiry(**body.model_dump()))
    session.commit()
    return DocumentOut.of(document, business.today(session))


@router.patch("/{document_id}")
def change_document(document_id: int, body: DocumentChange, session: DbSession, user: CurrentUser) -> DocumentOut:
    """Rename it, move it to another folder, or both."""
    document = documents.document_to_open(session, user, document_id)
    if body.name is not None:
        documents.rename_document(session, user, document_id, body.name)
    if body.folder is not None:
        documents.move_document(session, user, document_id, body.folder)
    session.commit()
    return DocumentOut.of(document, business.today(session))


@router.delete("/{document_id}")
def delete_document(document_id: int, session: DbSession, user: CurrentUser) -> DocumentOut:
    document = documents.delete_document(session, user, document_id)
    session.commit()
    return DocumentOut.of(document, business.today(session))


@router.post("/{document_id}/restore")
def restore_document(document_id: int, session: DbSession, user: CurrentUser) -> DocumentOut:
    document = documents.restore_document(session, user, document_id)
    session.commit()
    return DocumentOut.of(document, business.today(session))
