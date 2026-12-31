"""Several payout files at once in Reconcile: each payout finds its deposit, and one OK books them all (B2, B7).
An eBay file stands alone. Whatnot's Ledger and its weekly reports are read together (services/whatnot_payouts.py).

Two steps. ``review_files`` does the whole job on trial and then undoes it, so what the review shows is exactly what
OK will do: the sales entry, the cost of goods entry and the deposit. ``approve_payouts`` takes the same files again
and does it for good. Each payout stands alone in both: one that has a problem waits, and the others go through.
"""

from __future__ import annotations

import enum
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from datetime import timedelta
from pathlib import Path
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import start_transaction
from ..errors import BookkeepingError, ImportRefused
from ..imports import ebay_payout, whatnot_payout
from ..imports.common import decode
from ..models import Channel, FeedLine, JournalEntry, JournalLine, Payout, PayoutStatus, User
from ..money import dollars
from ..permissions import Permission, require
from . import ebay_payouts, feeds, uploads, whatnot_payouts
from .payout_deposits import FindDeposit, named_deposit, named_in, open_deposits

# The money goes out on the payout date; weekends and holidays can hold it back at the bank.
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


class Source(Protocol):
    """Where payouts come from: one eBay file, or the files of Whatnot together."""

    name: str

    def refs(self) -> list[str]: ...

    def book(self, session: Session, user: User | None, ref: str, kept: bool, find_deposit: FindDeposit) -> Payout:
        """Make the payout, or say why not. ``kept``: the files will be kept, so the payout names its copy.
        ``find_deposit``: the entries get the day of that bank line."""

    def keep(self, ref: str, files_dir: Path | None) -> None: ...


@dataclass
class EbaySource:
    file: PayoutFile
    stored_names: dict[str, str] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return self.file.name

    def refs(self) -> list[str]:
        if not ebay_payout.looks_like(decode(self.file.data)):
            raise ImportRefused(
                "This is not an eBay payout file, and not a Whatnot Ledger or weekly report. Nothing was imported."
            )
        return ebay_payouts.payout_refs(self.file.data)

    def book(self, session: Session, user: User | None, ref: str, kept: bool, find_deposit: FindDeposit) -> Payout:
        name = self.name
        if kept:
            name = self.stored_names[ref] = uploads.stored_name_for(f"{ref}-{self.name}")
        (payout,) = ebay_payouts.import_ebay_file(
            session, user, self.file.data, name, only_payout=ref, find_deposit=find_deposit
        )
        return payout

    def keep(self, ref: str, files_dir: Path | None) -> None:
        uploads.keep_copy(self.file.data, self.stored_names[ref], files_dir)


@dataclass
class WhatnotSource:
    files: list[PayoutFile]
    stored_names: list[str] = field(default_factory=list)
    payouts: dict[str, whatnot_payouts.WhatnotPayout] | None = None

    @property
    def name(self) -> str:
        return ", ".join(file.name for file in self.files)

    def refs(self) -> list[str]:
        if self.payouts is None:
            self.payouts = whatnot_payouts.read_payouts([(file.name, file.data) for file in self.files])
        return list(self.payouts)

    def book(self, session: Session, user: User | None, ref: str, kept: bool, find_deposit: FindDeposit) -> Payout:
        self.refs()
        if kept and not self.stored_names:
            self.stored_names = [uploads.stored_name_for(f"Whatnot-{file.name}") for file in self.files]
        ledger = next(i for i, file in enumerate(self.files) if whatnot_payout.is_ledger(file.data))
        name = self.stored_names[ledger] if kept else self.files[ledger].name
        return whatnot_payouts.import_payout(session, user, self.payouts[ref], name, find_deposit)

    def keep(self, ref: str, files_dir: Path | None) -> None:
        """All the files are kept, once, whichever of their payouts is booked."""
        for file, stored_name in zip(self.files, self.stored_names, strict=True):
            uploads.keep_copy(file.data, stored_name, files_dir)


def _sources(files: Sequence[PayoutFile]) -> list[Source]:
    whatnot = [file for file in files if whatnot_payout.file_kind(file.data) is not None]
    sources: list[Source] = [EbaySource(file) for file in files if file not in whatnot]
    return [*sources, WhatnotSource(whatnot)] if whatnot else sources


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
        for source in _sources(files):
            rows += _review_source(session, user, source, seen={row.payout_ref for row in rows})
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
    source_by_ref = _sources_by_payout(_sources(files))
    results = []
    for item in approved:
        source = source_by_ref.get(item.payout_ref)
        if source is None:
            raise BookkeepingError(f"Payout {item.payout_ref} is not in these files.")
        try:
            with session.begin_nested():
                results.append(_book(session, user, source, item))
        except BookkeepingError as problem:
            results.append(BatchResult(item.payout_ref, reconciled=False, problem=str(problem)))
        else:
            source.keep(item.payout_ref, files_dir)
    return results


def _review_source(session: Session, user: User | None, source: Source, seen: set[str]) -> list[ReviewedPayout]:
    try:
        refs = source.refs()
    except BookkeepingError as problem:
        return [ReviewedPayout(source.name, BatchStatus.BLOCKED, str(problem))]
    rows = []
    for ref in refs:
        if ref in seen:
            row = ReviewedPayout(source.name, BatchStatus.BLOCKED, "This payout is in the batch twice.")
        else:
            try:
                with session.begin_nested():
                    row = _review_payout(session, user, source, ref)
            except BookkeepingError as problem:
                row = ReviewedPayout(source.name, BatchStatus.BLOCKED, str(problem))
        rows.append(replace(row, payout_ref=ref))
    return rows


def _review_payout(session: Session, user: User | None, source: Source, ref: str) -> ReviewedPayout:
    payout = source.book(session, user, ref, kept=False, find_deposit=_certain_deposit)
    _require_amounts_to_add_up(payout)
    entries = _entries_to_show(session, payout)
    if payout.status != PayoutStatus.POSTED:
        reasons = [payout.failed_checks, *(line.review_reason for line in payout.lines), NEEDS_A_LOOK]
        reason = " ".join(dict.fromkeys(filter(None, reasons)))
        return ReviewedPayout(source.name, BatchStatus.NEEDS_A_LOOK, reason, payout, entries=entries)
    deposits, reason = _find_deposits(session, payout)
    if not deposits:
        status = BatchStatus.BLOCKED
    else:
        status = BatchStatus.PICK_DEPOSIT if reason else BatchStatus.READY
    return ReviewedPayout(
        source.name,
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
    no_deposit = NO_DEPOSIT.format(amount=dollars(payout.net_cents), first=first, last=last)
    lines = open_deposits(session, payout)
    named = tuple(named_in(payout, lines))
    if len(named) == 1:
        return named, ""
    in_time = tuple(line for line in lines if first <= line.line_date <= last)
    if payout.channel == Channel.WHATNOT:  # how a bank words these isn't known, so only the amount and the date count
        return in_time, "" if len(in_time) == 1 else PICK_DEPOSIT if in_time else no_deposit
    from_ebay = tuple(line for line in in_time if EBAY_IN_BANK_TEXT in line.description.upper())
    if from_ebay:
        return from_ebay, "" if len(from_ebay) == 1 else PICK_DEPOSIT
    if in_time:
        return in_time, NOT_FROM_EBAY
    return (), no_deposit


def _certain_deposit(session: Session, payout: Payout) -> FeedLine | None:
    deposits, reason = _find_deposits(session, payout)
    return deposits[0] if deposits and not reason else None


def _split_shared_deposits(rows: list[ReviewedPayout]) -> list[ReviewedPayout]:
    """Two payouts of the same amount can both fit the only open deposit; then neither is certain."""
    claims = Counter(row.deposit.id for row in rows if row.deposit)
    return [
        replace(row, status=BatchStatus.PICK_DEPOSIT, reason=SHARED_DEPOSIT, deposit=None)
        if row.deposit and claims[row.deposit.id] > 1
        else row
        for row in rows
    ]


def _book(session: Session, user: User | None, source: Source, item: ApprovedPayout) -> BatchResult:
    line = session.get(FeedLine, item.line_id) if item.line_id is not None else None

    def find_deposit(session: Session, payout: Payout) -> FeedLine | None:
        fits = line is not None and line.amount_cents == payout.net_cents
        return line if fits else named_deposit(session, payout)

    payout = source.book(session, user, item.payout_ref, kept=True, find_deposit=find_deposit)
    _require_amounts_to_add_up(payout)
    if payout.status != PayoutStatus.POSTED:
        return BatchResult(payout.payout_ref, reconciled=False, payout=payout)
    if line is None:
        raise BookkeepingError(f"Pick the deposit for payout {payout.payout_ref}.")
    feeds.match_line(session, user, line, [payout.entry_id])
    return BatchResult(payout.payout_ref, reconciled=True, payout=payout)


def _sources_by_payout(sources: Sequence[Source]) -> dict[str, Source]:
    """Where each payout comes from. A file that can't be read is passed over: the review already said so."""
    source_by_ref: dict[str, Source] = {}
    for source in sources:
        try:
            refs = source.refs()
        except BookkeepingError:
            continue
        for ref in refs:
            source_by_ref.setdefault(ref, source)
    return source_by_ref


def _require_amounts_to_add_up(payout: Payout) -> None:
    """No screen can fix a file whose rows don't come to its own total, so it is not even kept as a draft."""
    if payout.file_amount_cents is not None and payout.file_amount_cents != payout.net_cents:
        raise BookkeepingError(
            f"The rows add up to {dollars(payout.net_cents)}, but the file says {dollars(payout.file_amount_cents)}. "
            f"Download it from {ebay_payouts.PLATFORMS[payout.channel].name} again."
        )
