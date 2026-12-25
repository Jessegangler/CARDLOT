"""Several eBay payout files at once in Reconcile: each payout finds its deposit, and one OK books them all (B2, B7).

Two steps. ``review_files`` does the whole job on trial and then undoes it, so what the review shows is exactly what
OK will do: the sales entry, the cost of goods entry and the deposit. ``approve_payouts`` takes the same files again
and does it for good. Each payout stands alone in both: one that has a problem waits, and the others go through.
"""

from __future__ import annotations

import enum
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import start_transaction
from ..errors import BookkeepingError, ImportRefused
from ..imports import ebay_payout
from ..imports.common import decode
from ..models import Account, FeedLine, FeedLineStatus, JournalEntry, JournalLine, Payout, PayoutStatus, User
from ..money import dollars
from ..permissions import Permission, require
from . import accounts as acct
from . import ebay_payouts, feeds, uploads

# eBay sends the money on the payout date; weekends and holidays can hold it back at the bank.
DEPOSIT_WINDOW = timedelta(days=7)
EBAY_IN_BANK_TEXT = "EBAY"

NO_DEPOSIT = "No open {amount} deposit from {first:%b %d} to {last:%b %d}. Drop the file again once the bank shows it."
PICK_DEPOSIT = "More than one deposit could be this payout. Pick the right one."
NOT_FROM_EBAY = "The amount fits, but the bank text does not say eBay. Pick the deposit if it is the right one."
SHARED_DEPOSIT = "Another payout here fits the same deposit. Pick the deposit for the right one."
NEEDS_A_LOOK = "Goes to Payouts for you to fix first."


class BatchStatus(enum.StrEnum):
    """``ready``: OK books it. ``pick_deposit``: Jesse says which deposit it is. ``needs_a_look``: OK puts it in
    Payouts as a draft, for example to pick a card. ``blocked``: nothing can be done with it now."""

    READY = "ready"
    PICK_DEPOSIT = "pick_deposit"
    NEEDS_A_LOOK = "needs_a_look"
    BLOCKED = "blocked"


@dataclass(frozen=True)
class PayoutFile:
    name: str
    data: bytes


@dataclass(frozen=True)
class ReviewedPayout:
    """A row of the review. A file that can't be read is one blocked row with no ``payout``. ``entries`` are the
    sales entry and the cost of goods entry as OK will book them."""

    file_name: str
    status: BatchStatus
    reason: str = ""
    payout: Payout | None = None
    payout_ref: str = ""
    entries: tuple[JournalEntry, ...] = ()
    deposits: tuple[FeedLine, ...] = ()
    deposit: FeedLine | None = None


@dataclass(frozen=True)
class ApprovedPayout:
    """One payout Jesse OKed, and the deposit it goes with; no deposit for one that only goes to Payouts."""

    payout_ref: str
    line_id: int | None


@dataclass(frozen=True)
class BatchResult:
    """``reconciled`` when booked and matched to its deposit. ``payout`` without it is a draft waiting in Payouts;
    neither means nothing was saved for this payout, and ``problem`` says why."""

    payout_ref: str
    reconciled: bool
    payout: Payout | None = None
    problem: str = ""


def review_files(session: Session, user: User | None, files: Sequence[PayoutFile]) -> list[ReviewedPayout]:
    """What OK would do with each payout in the files. Saves nothing."""
    require(user, "reconcile", Permission.POST)
    trial = session.begin_nested()
    try:
        rows: list[ReviewedPayout] = []
        for file in files:
            rows += _review_file(session, user, file, seen={row.payout_ref for row in rows})
        return _split_shared_deposits(rows)
    finally:
        trial.rollback()


def approve_payouts(
    session: Session,
    user: User | None,
    files: Sequence[PayoutFile],
    approved: Sequence[ApprovedPayout],
    files_dir: Path | None,
) -> list[BatchResult]:
    """Book each approved payout and match it to its deposit. One that no longer fits is left out and says why."""
    require(user, "reconcile", Permission.POST)
    if not approved:
        raise BookkeepingError("Tick at least one payout.")
    start_transaction(session)
    file_by_ref = _files_by_payout(files)
    results = []
    for item in approved:
        file = file_by_ref.get(item.payout_ref)
        if file is None:
            raise BookkeepingError(f"Payout {item.payout_ref} is not in these files.")
        stored_name = uploads.stored_name_for(f"{item.payout_ref}-{file.name}")
        try:
            with session.begin_nested():
                results.append(_book(session, user, file, item, stored_name))
        except BookkeepingError as problem:
            results.append(BatchResult(item.payout_ref, reconciled=False, problem=str(problem)))
        else:
            uploads.keep_copy(file.data, stored_name, files_dir)
    return results


def _review_file(session: Session, user: User | None, file: PayoutFile, seen: set[str]) -> list[ReviewedPayout]:
    try:
        refs = _payout_refs(file)
    except BookkeepingError as problem:
        return [ReviewedPayout(file.name, BatchStatus.BLOCKED, str(problem))]
    rows = []
    for ref in refs:
        if ref in seen:
            row = ReviewedPayout(file.name, BatchStatus.BLOCKED, "This payout is in the batch twice.")
        else:
            try:
                with session.begin_nested():
                    row = _review_payout(session, user, file, ref)
            except BookkeepingError as problem:
                row = ReviewedPayout(file.name, BatchStatus.BLOCKED, str(problem))
        rows.append(replace(row, payout_ref=ref))
    return rows


def _review_payout(session: Session, user: User | None, file: PayoutFile, ref: str) -> ReviewedPayout:
    (payout,) = ebay_payouts.import_ebay_file(session, user, file.data, file.name, only_payout=ref)
    _require_amounts_to_add_up(payout)
    entries = _entries_to_show(session, payout)
    if payout.status != PayoutStatus.POSTED:
        reasons = [payout.failed_checks, *(line.review_reason for line in payout.lines), NEEDS_A_LOOK]
        reason = " ".join(dict.fromkeys(filter(None, reasons)))
        return ReviewedPayout(file.name, BatchStatus.NEEDS_A_LOOK, reason, payout, entries=entries)
    deposits, reason = _find_deposits(session, payout)
    if not deposits:
        status = BatchStatus.BLOCKED
    else:
        status = BatchStatus.PICK_DEPOSIT if reason else BatchStatus.READY
    return ReviewedPayout(
        file.name,
        status,
        reason,
        payout,
        entries=entries,
        deposits=deposits,
        deposit=deposits[0] if status == BatchStatus.READY else None,
    )


def _entries_to_show(session: Session, payout: Payout) -> tuple[JournalEntry, ...]:
    """The sales entry, then the cost of goods entry, with the accounts read now: once the trial is undone, nothing
    more about them can be read."""
    return tuple(
        session.scalars(
            select(JournalEntry)
            .where(JournalEntry.id.in_([payout.entry_id, payout.cogs_entry_id]))
            .options(selectinload(JournalEntry.lines).joinedload(JournalLine.account))
            .order_by(JournalEntry.id)
            .execution_options(populate_existing=True)
        )
    )


def _find_deposits(session: Session, payout: Payout) -> tuple[tuple[FeedLine, ...], str]:
    """The open bank lines that could be this payout, and why Jesse must pick; no reason when it is certain."""
    first, last = payout.payout_date, payout.payout_date + DEPOSIT_WINDOW
    lines = session.scalars(
        select(FeedLine)
        .join(Account)
        .where(
            Account.id == acct.find_account_id(session, acct.BUSINESS_BANK),
            FeedLine.status == FeedLineStatus.UNMATCHED,
            FeedLine.amount_cents == payout.net_cents,
        )
        .order_by(FeedLine.line_date, FeedLine.id)
    ).all()
    named = tuple(line for line in lines if payout.payout_ref.upper() in line.description.upper())
    if len(named) == 1:
        return named, ""
    in_time = tuple(line for line in lines if first <= line.line_date <= last)
    from_ebay = tuple(line for line in in_time if EBAY_IN_BANK_TEXT in line.description.upper())
    if from_ebay:
        return from_ebay, "" if len(from_ebay) == 1 else PICK_DEPOSIT
    if in_time:
        return in_time, NOT_FROM_EBAY
    return (), NO_DEPOSIT.format(amount=dollars(payout.net_cents), first=first, last=last)


def _split_shared_deposits(rows: list[ReviewedPayout]) -> list[ReviewedPayout]:
    """Two payouts of the same amount can both fit the only open deposit; then neither is certain."""
    claims = Counter(row.deposit.id for row in rows if row.deposit)
    return [
        replace(row, status=BatchStatus.PICK_DEPOSIT, reason=SHARED_DEPOSIT, deposit=None)
        if row.deposit and claims[row.deposit.id] > 1
        else row
        for row in rows
    ]


def _book(session: Session, user: User | None, file: PayoutFile, item: ApprovedPayout, stored_name: str) -> BatchResult:
    (payout,) = ebay_payouts.import_ebay_file(session, user, file.data, stored_name, only_payout=item.payout_ref)
    _require_amounts_to_add_up(payout)
    if payout.status != PayoutStatus.POSTED:
        return BatchResult(payout.payout_ref, reconciled=False, payout=payout)
    line = session.get(FeedLine, item.line_id) if item.line_id is not None else None
    if line is None:
        raise BookkeepingError(f"Pick the deposit for payout {payout.payout_ref}.")
    feeds.match_line(session, user, line, [payout.entry_id])
    return BatchResult(payout.payout_ref, reconciled=True, payout=payout)


def _files_by_payout(files: Sequence[PayoutFile]) -> dict[str, PayoutFile]:
    """The file each payout is in. A file that can't be read is passed over: the review already said so."""
    file_by_ref: dict[str, PayoutFile] = {}
    for file in files:
        try:
            refs = _payout_refs(file)
        except BookkeepingError:
            continue
        for ref in refs:
            file_by_ref.setdefault(ref, file)
    return file_by_ref


def _payout_refs(file: PayoutFile) -> list[str]:
    if not ebay_payout.looks_like(decode(file.data)):
        raise ImportRefused("Not an eBay payout CSV. Whatnot payout files come later.")
    return ebay_payouts.payout_refs(file.data)


def _require_amounts_to_add_up(payout: Payout) -> None:
    """No screen can fix a file whose rows don't come to its own total, so it is not even kept as a draft."""
    if payout.file_amount_cents is not None and payout.file_amount_cents != payout.net_cents:
        raise BookkeepingError(
            f"The rows add up to {dollars(payout.net_cents)}, but the file says {dollars(payout.file_amount_cents)}. "
            "Download it from eBay again."
        )
