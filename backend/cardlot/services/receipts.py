"""Receipt photos and PDFs kept with an entry (flowchart B1 A, B6 A).

The file type is read from the file's first bytes, not from its name or the browser's claim. Files are stored
under ``files/receipts`` with a server-chosen name, so nothing a user types reaches the file system.
"""

from __future__ import annotations

import secrets
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import JournalEntry, Receipt, User
from ..permissions import Permission, require
from .kept_files import kept_file

RECEIPTS_FOLDER = "receipts"
MAX_RECEIPT_BYTES = 15 * 1024 * 1024

# Leading bytes -> (content type, file extension).
SIGNATURES: list[tuple[bytes, str, str]] = [
    (b"\xff\xd8\xff", "image/jpeg", ".jpg"),
    (b"\x89PNG\r\n\x1a\n", "image/png", ".png"),
    (b"%PDF-", "application/pdf", ".pdf"),
]


def can_be_receipt(data: bytes) -> bool:
    return 0 < len(data) <= MAX_RECEIPT_BYTES and _detect(data) is not None


def _detect(data: bytes) -> tuple[str, str] | None:
    for signature, content_type, extension in SIGNATURES:
        if data.startswith(signature):
            return content_type, extension
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    if data[4:12] in (b"ftypheic", b"ftypheix", b"ftypmif1", b"ftypheim"):
        return "image/heic", ".heic"
    return None


def attach_receipt(
    session: Session, user: User | None, entry: JournalEntry, data: bytes, file_name: str, files_dir: Path | None
) -> Receipt:
    """Keeps the file with the entry. Any status: a receipt changes no amounts."""
    require(user, "attach receipts", Permission.KEEP_BOOKS, Permission.LOG_OWN)
    if entry.created_by_id != user.id:
        require(user, "attach receipts to someone else's entry", Permission.KEEP_BOOKS)
    if files_dir is None:
        raise BookkeepingError("This server has no folder for files, so receipts cannot be kept.")
    if not data:
        raise BookkeepingError("The receipt file is empty.")
    if len(data) > MAX_RECEIPT_BYTES:
        raise BookkeepingError(f"The receipt is larger than {MAX_RECEIPT_BYTES // (1024 * 1024)} MB.")
    detected = _detect(data)
    if detected is None:
        raise BookkeepingError("A receipt must be a photo (JPEG, PNG, WebP or HEIC) or a PDF.")
    content_type, extension = detected
    stored_name = f"entry-{entry.id}-{secrets.token_hex(8)}{extension}"
    folder = files_dir / RECEIPTS_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    (folder / stored_name).write_bytes(data)
    receipt = Receipt(
        entry_id=entry.id,
        file_name=Path(file_name).name[:255] or stored_name,
        stored_name=stored_name,
        content_type=content_type,
        size_bytes=len(data),
        uploaded_by_id=user.id if user else None,
    )
    session.add(receipt)
    session.flush()
    audit.log(session, user, "receipt.attach", "entry", entry.id, receipt.file_name)
    return receipt


def receipts_for(session: Session, entry_id: int) -> list[Receipt]:
    return list(session.scalars(select(Receipt).where(Receipt.entry_id == entry_id).order_by(Receipt.id)))


def count_by_entry(session: Session) -> dict[int, int]:
    """How many files each entry has, for the Files column; entries without any are left out."""
    counts = session.execute(select(Receipt.entry_id, func.count()).group_by(Receipt.entry_id))
    return {entry_id: files for entry_id, files in counts}


def receipt_path(receipt: Receipt, files_dir: Path | None) -> Path:
    path = kept_file(files_dir, RECEIPTS_FOLDER, receipt.stored_name)
    if path is None:
        raise NotFound(f"The file for receipt {receipt.id} is missing.")
    return path
