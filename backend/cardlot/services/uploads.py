"""The Bookkeeping drop zone (B11 A): work out what each file is from its header row, keep a copy, import it.

A file the app does not recognise is refused with the reason; nothing is ever half imported (B10 C).
"""

from __future__ import annotations

import csv
import logging
import os
import re
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path

from sqlalchemy.orm import Session

from ..errors import ImportRefused
from ..imports import bank_csv, ebay_payout, inventory_sheet, paypal, venmo, whatnot_payout, xero_journals
from ..imports.common import csv_rows, decode
from ..imports.spreadsheet import is_xlsx, xlsx_rows
from ..models import Payout, User
from ..money import dollars
from . import accounts as acct
from . import ebay_payouts, feeds, go_live, wallet_statements
from .backups import UNFINISHED_SUFFIX
from .payout_deposits import FindDeposit, named_deposit

UPLOADS_FOLDER = "uploads"
SAFE_NAME_PATTERN = re.compile(r"[^A-Za-z0-9._-]+")
WHATNOT_TOGETHER = (
    "A Whatnot payout needs its Ledger and its weekly reports together. Drop them all at once in Bookkeeping, "
    'Reconcile, on "Drop your payout files here". Nothing was imported.'
)

logger = logging.getLogger(__name__)


@dataclass
class UploadResult:
    kind: str
    payouts: list[Payout] = field(default_factory=list)
    feed_lines_added: int = 0
    feed_lines_skipped: int = 0
    summary: str = ""
    stored_name: str = ""


# What each kind of file is called in messages, and what the Imports and exports form can ask for.
KIND_NAMES = {
    "ebay_payout": "an eBay payout CSV",
    "bank_statement": "a bank statement CSV",
    "paypal_statement": "a PayPal statement CSV",
    "venmo_statement": "a Venmo statement CSV",
    "xero_journal_report": "a Xero Journal Report",
    "inventory_sheet": "the inventory sheet",
}

# The form asks for "bank_statement" for any of these. Each layout belongs to one account, never to another.
STATEMENT_ACCOUNTS = {
    "bank_statement": acct.BUSINESS_BANK,
    "paypal_statement": acct.PAYPAL,
    "venmo_statement": acct.VENMO,
}


def detect_kind(data: bytes) -> str:
    """Which known file this is, from its header row; ImportRefused when it is none of them."""
    if is_xlsx(data):
        rows = xlsx_rows(data)
        if xero_journals.looks_like(rows):
            return "xero_journal_report"
        if inventory_sheet.looks_like(rows):
            return "inventory_sheet"
    else:
        text = decode(data)
        if ebay_payout.looks_like(text):
            return "ebay_payout"
        if bank_csv.looks_like(text):
            return "bank_statement"
        if paypal.looks_like(text):
            return "paypal_statement"
        if whatnot_payout.file_kind(text) is not None:
            raise ImportRefused(WHATNOT_TOGETHER)
        venmo.refuse_personal(text)
        if venmo.looks_like(text):
            return "venmo_statement"
        if inventory_sheet.looks_like(csv_rows(text)):
            return "inventory_sheet"
    raise ImportRefused(
        "CARDLOT doesn't know this file. It reads payout files from eBay, statements from the bank, PayPal and Venmo, "
        "Xero's Journal Report and the inventory sheet. Nothing was imported."
    )


def import_upload(
    session: Session,
    user: User | None,
    data: bytes,
    file_name: str,
    files_dir: Path | None,
    expected_kind: str | None = None,
    covering: tuple[date, date] | None = None,
    account_name: str | None = None,
    find_deposit: FindDeposit = named_deposit,
) -> UploadResult:
    """Import one file. ``expected_kind`` is what the Imports and exports form said it is: another kind of file
    is refused before anything is read in. ``covering`` is the Journal Report's date range from the same form,
    and ``account_name`` the account a statement is for. ``find_deposit`` is for a payout file: how its
    deposit is known."""
    # The bank statement belongs to whichever account is picked in Settings.
    bank = acct.business_bank_name(session)
    accounts = {kind: bank if name == acct.BUSINESS_BANK else name for kind, name in STATEMENT_ACCOUNTS.items()}
    if account_name and account_name not in accounts.values():
        raise ImportRefused(
            f"{file_name}: the app can't read {account_name} statements yet, only those of "
            f"{', '.join(accounts.values())}. Nothing was imported."
        )
    try:
        kind = detect_kind(data)
    except ImportRefused as refused:
        raise ImportRefused(f"{file_name}: {refused}") from refused
    any_statement = expected_kind == "bank_statement" and kind in STATEMENT_ACCOUNTS
    if expected_kind and kind != expected_kind and not any_statement:
        raise ImportRefused(
            f"{file_name} is {KIND_NAMES[kind]}, not {KIND_NAMES.get(expected_kind, expected_kind)}. "
            "Nothing was imported."
        )
    if account_name and accounts.get(kind) != account_name:
        belongs = f"It belongs to {accounts[kind]}. " if kind in accounts else ""
        raise ImportRefused(
            f"{file_name} is {KIND_NAMES[kind]}, not a statement of {account_name}. {belongs}Nothing was imported."
        )
    stored_name = stored_name_for(file_name)
    if kind == "ebay_payout":
        payouts = ebay_payouts.import_ebay_file(session, user, decode(data), stored_name, find_deposit=find_deposit)
        keep_copy(data, stored_name, files_dir)
        feeds.auto_reconcile_payouts(session, user)
        return UploadResult(kind=kind, payouts=payouts, stored_name=stored_name)
    if kind == "bank_statement":
        result = feeds.import_bank_file(session, user, decode(data), stored_name, acct.BUSINESS_BANK)
        keep_copy(data, stored_name, files_dir)
        return UploadResult(kind=kind, feed_lines_added=len(result.added), feed_lines_skipped=result.skipped_duplicates)
    if kind in STATEMENT_ACCOUNTS:
        try:
            wallet = wallet_statements.import_file(session, user, decode(data), stored_name, STATEMENT_ACCOUNTS[kind])
        except ImportRefused as refused:
            raise ImportRefused(f"{file_name}: {refused}") from refused
        keep_copy(data, stored_name, files_dir)
        return UploadResult(
            kind=kind,
            feed_lines_added=len(wallet.added),
            feed_lines_skipped=wallet.already_in,
            summary=wallet.summary(),
        )
    rows = xlsx_rows(data) if is_xlsx(data) else csv_rows(decode(data))
    if kind == "xero_journal_report":
        journals = go_live.import_xero_journals(session, user, rows, covering)
        summary = f"{journals.journals} Xero journals, {journals.lines} lines"
        if journals.first_date and journals.last_date:
            summary += f", {journals.first_date:%b %d, %Y} to {journals.last_date:%b %d, %Y}"
        if journals.added_accounts:
            summary += f"; added inactive accounts deleted in Xero: {', '.join(journals.added_accounts)}"
        if journals.inventory:
            summary += f"; {_against_the_books(journals.inventory)}"
    else:
        cards = go_live.import_inventory_sheet(session, user, rows)
        what = f"{cards.cards} cards"
        if cards.updated is not None:
            what = f"{cards.updated} existing cards filled in where they were blank"
            if cards.not_matched:
                what += f"; {cards.not_matched} rows of the sheet match no card and were left out"
        if cards.books:
            summary = f"{what}; {_against_the_books(cards.books)}"
        else:
            summary = f"{what}; unsold cost {dollars(cards.unsold_cost_cents)}, to compare once the books are in"
    keep_copy(data, stored_name, files_dir)
    return UploadResult(kind=kind, summary=summary, stored_name=stored_name)


def _against_the_books(inventory: go_live.InventoryComparison) -> str:
    return (
        f"unsold cost {dollars(inventory.unsold_cost_cents)} vs 1290 Card Inventory "
        f"{dollars(inventory.inventory_account_cents)} (difference {dollars(inventory.difference_cents)})"
    )


def stored_name_for(file_name: str) -> str:
    """The name a file is kept under: when it came in, then its own name made safe."""
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    return f"{stamp}-{SAFE_NAME_PATTERN.sub('_', Path(file_name).name) or 'upload.csv'}"


def keep_copy(data: bytes, stored_name: str, files_dir: Path | None) -> None:
    """Store the original file once it imported, under ``stored_name`` from UploadResult (B2 B: the file is
    stored on the payout). What an eBay or Whatnot file says about buyers is left out (#462)."""
    if files_dir is None:
        return
    folder = files_dir / UPLOADS_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    (folder / stored_name).write_bytes(_without_buyers(data))


def _without_buyers(data: bytes) -> bytes:
    if is_xlsx(data):
        return data
    if ebay_payout.looks_like(decode(data)):
        return ebay_payout.without_buyers(data)
    return whatnot_payout.without_buyers(data)


def forget_buyers(files_dir: Path | None) -> None:
    """At every start: take the buyers out of eBay files kept before #462, also when a backup brought one back. The
    next daily backup then replaces its own copy too, because the size changed."""
    if files_dir is None:
        return
    # Every file, whatever it is called: an eBay file is known by its header row.
    for path in (files_dir / UPLOADS_FOLDER).glob("*"):
        if not path.is_file() or path.name.endswith(UNFINISHED_SUFFIX):
            continue
        try:
            data = path.read_bytes()
            cleaned = _without_buyers(data)
            if cleaned != data:
                unfinished = path.with_name(path.name + UNFINISHED_SUFFIX)
                unfinished.write_bytes(cleaned)
                os.replace(unfinished, path)
        except (OSError, csv.Error):  # open in Excel, for one, or damaged. CARDLOT must start all the same.
            logger.warning("Could not take the buyers out of an uploaded eBay file; trying again at the next start.")
