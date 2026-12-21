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
from ..imports import bank_csv, ebay_payout, inventory_sheet, xero_journals
from ..imports.common import decode
from ..imports.spreadsheet import is_xlsx, xlsx_rows
from ..models import Payout, User
from ..money import dollars
from . import ebay_payouts, feeds, go_live

UPLOADS_FOLDER = "uploads"
SAFE_NAME_PATTERN = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass
class UploadResult:
    kind: str
    payouts: list[Payout] = field(default_factory=list)
    feed_lines_added: int = 0
    feed_lines_skipped: int = 0
    summary: str = ""


def import_upload(
    session: Session, user: User | None, data: bytes, file_name: str, files_dir: Path | None
) -> UploadResult:
    if is_xlsx(data):
        return _import_spreadsheet(session, user, data, file_name, files_dir)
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
    raise ImportRefused(
        f"{file_name}: not a file the app knows (eBay payout CSV, bank CSV, Xero Journal Report or inventory sheet). "
        "Nothing was imported."
    )


def _import_spreadsheet(
    session: Session, user: User | None, data: bytes, file_name: str, files_dir: Path | None
) -> UploadResult:
    """Go-live files (B10 D): Xero's Journal Report and the inventory sheet, both exported to Excel."""
    rows = xlsx_rows(data)
    if xero_journals.looks_like(rows):
        result = go_live.import_xero_journals(session, user, rows)
        summary = f"{result.journals} Xero journals, {result.lines} lines"
        if result.added_accounts:
            summary += f"; added inactive accounts deleted in Xero: {', '.join(result.added_accounts)}"
        kind = "xero_journal_report"
    elif inventory_sheet.looks_like(rows):
        cards = go_live.import_inventory_sheet(session, user, rows)
        summary = (
            f"{cards.cards} cards; unsold cost {dollars(cards.unsold_cost_cents)} vs 1290 Card Inventory "
            f"{dollars(cards.inventory_account_cents)} (difference {dollars(cards.difference_cents)})"
        )
        kind = "inventory_sheet"
    else:
        raise ImportRefused(f"{file_name}: an Excel file the app does not know. Nothing was imported.")
    _keep_copy(data, _stored_name(file_name), files_dir)
    return UploadResult(kind=kind, summary=summary)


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
