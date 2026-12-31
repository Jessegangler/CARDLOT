"""Receipts kept with an entry: /api/bookkeeping/entries/:id/receipt(s) and /api/bookkeeping/receipts/:id/file.

Expenses and purchases are booked first; the screen then sends the photo to the new entry's id.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import JournalEntry, Receipt
from ..services import receipts
from ..services.kept_files import AS_IT_SAYS, shown_type

router = APIRouter(prefix="/api/bookkeeping", tags=["receipts"])


class ReceiptOut(BaseModel):
    id: int
    entry_id: int
    file_name: str
    content_type: str
    size_bytes: int
    uploaded_at: datetime
    url: str

    @classmethod
    def of(cls, receipt: Receipt) -> ReceiptOut:
        return cls(
            id=receipt.id,
            entry_id=receipt.entry_id,
            file_name=receipt.file_name,
            content_type=receipt.content_type,
            size_bytes=receipt.size_bytes,
            uploaded_at=receipt.uploaded_at,
            url=f"/api/bookkeeping/receipts/{receipt.id}/file",
        )


@router.post("/entries/{entry_id}/receipt", status_code=201)
async def attach_receipt(
    entry_id: int, file: UploadFile, request: Request, session: DbSession, user: CurrentUser
) -> ReceiptOut:
    """One photo (JPEG, PNG, WebP, HEIC) or PDF, up to 15 MB. An entry can have several."""
    entry = session.get(JournalEntry, entry_id)
    if entry is None:
        raise NotFound("This entry isn't in the books any more. Nothing was changed. Load this page again.")
    data = await file.read(receipts.MAX_RECEIPT_BYTES + 1)
    receipt = receipts.attach_receipt(session, user, entry, data, file.filename or "", request.app.state.files_dir)
    session.commit()
    return ReceiptOut.of(receipt)


@router.get("/entries/{entry_id}/receipts")
def list_receipts(entry_id: int, session: DbSession, _user: CurrentUser) -> list[ReceiptOut]:
    return [ReceiptOut.of(receipt) for receipt in receipts.receipts_for(session, entry_id)]


@router.get("/receipts/{receipt_id}/file")
def receipt_file(receipt_id: int, request: Request, session: DbSession, _user: CurrentUser) -> FileResponse:
    """The file itself, for viewing or saving. Send the sign-in token like any other call."""
    receipt = session.get(Receipt, receipt_id)
    if receipt is None:
        raise NotFound("This receipt isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    path = receipts.receipt_path(receipt, request.app.state.files_dir)
    return FileResponse(
        path,
        media_type=shown_type(receipt.content_type),
        filename=receipt.file_name,
        content_disposition_type="inline",
        headers=AS_IT_SAYS,
    )
