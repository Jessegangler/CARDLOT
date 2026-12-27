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
from ..services import business, document_expiry, document_folders, documents, expense_kinds, renewal_costs
from ..services.chart_admin import account_label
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
    cost_account_id: int | None
    cost_account_code: str
    cost_state: str
    """"waiting" for its payment, "booked", "paid_another_way", or empty when nothing was renewed or it was $0."""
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
            cost_account_id=document.cost_account_id,
            cost_account_code=(document.cost_account.code or "") if document.cost_account else "",
            cost_state=renewal_costs.state(document).value,
            earlier_versions=[VersionOut.of(each) for each in documents.earlier_versions(document)],
        )


class DocumentListOut(BaseModel):
    """``folders`` are the ones this login may see, in the order to show them."""

    folders: list[str]
    hidden_folders: list[str] = []  # of those: they still hold papers, but take no new ones (#494)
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
    cost_account_id: int | None = None


class CostAccountOut(BaseModel):
    id: int
    label: str


class CostIn(BaseModel):
    """``entry_id``: an expense that was logged for it. Without one, ``paid_another_way`` says it all."""

    entry_id: int | None = None
    paid_another_way: bool = True


def _expiry_form(
    expires_on: Annotated[date | None, Form()] = None,
    renews_every_months: Annotated[int | None, Form()] = None,
    renewal_cost_cents: Annotated[int | None, Form()] = None,
    renew_at: Annotated[str, Form()] = "",
    cost_account_id: Annotated[int | None, Form()] = None,
) -> Expiry:
    return Expiry(expires_on, renews_every_months, renewal_cost_cents, renew_at, cost_account_id)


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
    folders = document_folders.folders_for(session, user)
    hidden = document_folders.hidden_folders(session)
    return DocumentListOut(
        folders=list(folders),
        hidden_folders=[name for name in folders if name in hidden],
        documents=[DocumentOut.of(each, business.today(session)) for each in found],
    )


@router.get("/expiring")
def list_expiring(session: DbSession, user: CurrentUser) -> list[DocumentOut]:
    """Every paper with an expiration date, the first to run out first (#234)."""
    return [DocumentOut.of(each, business.today(session)) for each in document_expiry.papers_that_expire(session, user)]


@router.get("/cost-accounts")
def list_cost_accounts(session: DbSession, _user: CurrentUser) -> list[CostAccountOut]:
    """The accounts that what renewing costs may go to (#234)."""
    choices = expense_kinds.pickable_accounts(session)
    return [CostAccountOut(id=each.id, label=account_label(each)) for each in choices]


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
    document_expiry.checked(session, expiry)  # before the file is kept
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
    cost_account_id: Annotated[int | None, Form()] = None,
) -> DocumentOut:
    """A new version with a new date and what renewing cost this time. Reconcile suggests the cost on its bank line."""
    data = await _read(file)
    files_dir = request.app.state.files_dir
    document = document_expiry.renew(
        session, user, document_id, expires_on, cost_cents, file.filename or "", data, files_dir, cost_account_id
    )
    session.commit()
    return DocumentOut.of(document, business.today(session))


@router.put("/{document_id}/expiry")
def set_expiry(document_id: int, body: ExpiryIn, session: DbSession, user: CurrentUser) -> DocumentOut:
    """Adds, changes or removes when it expires."""
    document = document_expiry.set_expiry(session, user, document_id, Expiry(**body.model_dump()))
    session.commit()
    return DocumentOut.of(document, business.today(session))


@router.put("/{document_id}/cost")
def set_cost(document_id: int, body: CostIn, request: Request, session: DbSession, user: CurrentUser) -> DocumentOut:
    """How a renewal was paid, when it wasn't from a bank line (#234)."""
    if body.entry_id is not None:
        files_dir = request.app.state.files_dir
        document = renewal_costs.book_entry(session, user, document_id, body.entry_id, files_dir)
    else:
        document = renewal_costs.set_paid_another_way(session, user, document_id, body.paid_another_way)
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
