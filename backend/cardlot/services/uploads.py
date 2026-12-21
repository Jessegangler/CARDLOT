"""The Bookkeeping drop zone (B11 A): work out what each file is from its header row, keep a copy, import it.

A file the app does not recognise is refused with the reason; nothing is ever half imported (B10 C).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy.orm import Session

from ..errors import ImportRefused
from ..imports import bank_csv, ebay_payout
from ..imports.common import decode
from ..models import Payout, User
from . import ebay_payouts, feeds

UPLOADS_FOLDER = "uploads"
SAFE_NAME_PATTERN = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass
class UploadResult:
    kind: str
    payouts: list[Payout] = field(default_factory=list)
    feed_lines_added: int = 0
    feed_lines_skipped: int = 0


def import_upload(
    session: Session, user: User | None, data: bytes, file_name: str, files_dir: Path | None
) -> UploadResult:
    text = decode(data)
    if ebay_payout.looks_like(text):
        stored_name = _stored_name(file_name)
        payouts = ebay_payouts.import_ebay_file(session, user, text, stored_name)
        _keep_copy(data, stored_name, files_dir)
        feeds.auto_reconcile_payouts(session, user)
        return UploadResult(kind="ebay_payout", payouts=payouts)
    if bank_csv.looks_like(text):
        stored_name = _stored_name(file_name)
        result = feeds.import_bank_file(session, user, text, stored_name)
        _keep_copy(data, stored_name, files_dir)
        return UploadResult(
            kind="bank_statement", feed_lines_added=len(result.added), feed_lines_skipped=result.skipped_duplicates
        )
    raise ImportRefused(f"{file_name}: not a file the app knows (eBay payout or bank CSV). Nothing was imported.")


def _stored_name(file_name: str) -> str:
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    return f"{stamp}-{SAFE_NAME_PATTERN.sub('_', Path(file_name).name) or 'upload.csv'}"


def _keep_copy(data: bytes, stored_name: str, files_dir: Path | None) -> None:
    """Store the original file once it imported (B2 B: the file is stored on the payout)."""
    if files_dir is None:
        return
    folder = files_dir / UPLOADS_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    (folder / stored_name).write_bytes(data)
