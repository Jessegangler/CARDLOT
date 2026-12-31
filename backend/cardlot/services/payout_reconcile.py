"""Sabo in Reconcile: drop the eBay payout CSV on the bank line it paid, and the payout is imported, booked and
matched to that line in one step (B2 B with B7).

The payout file is imported as from the dashboard (all or nothing, a copy kept). A clean payout posts at once
and is matched to the line. A payout that needs a look (an order with no card, a failed check) stays a draft in
Payouts; the line waits until it is approved. If no payout in the file comes to the line's amount, nothing is
imported. A Whatnot payout needs several files, so those go to services/payout_batch.py.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from sqlalchemy.orm import Session

from ..errors import BookkeepingError, ImportRefused
from ..imports import ebay_payout, whatnot_payout
from ..imports.common import decode
from ..models import FeedLine, FeedLineStatus, Payout, PayoutStatus, User
from ..money import dollars
from ..permissions import Permission, require
from . import feeds, uploads
from .payout_deposits import FindDeposit, named_deposit


@dataclass(frozen=True)
class PayoutReconcileResult:
    """``reconciled`` when the line is done; otherwise the payout waits for review in Payouts."""

    reconciled: bool
    payout: Payout


def _deposit_is(line: FeedLine) -> FindDeposit:
    """The first payout of the line's amount is the one it goes with. Others in the file have their own deposit."""
    waiting = [line]

    def find(session: Session, payout: Payout) -> FeedLine | None:
        if waiting and payout.net_cents == line.amount_cents:
            return waiting.pop()
        return named_deposit(session, payout)

    return find


def reconcile_with_payout_file(
    session: Session, user: User | None, line: FeedLine, data: bytes, file_name: str, files_dir: Path | None
) -> PayoutReconcileResult:
    require(user, "reconcile", Permission.POST)
    if line.status != FeedLineStatus.UNMATCHED:
        raise BookkeepingError("This bank line has its match already. Nothing was changed. Load this page again.")
    if whatnot_payout.file_kind(data) is not None:
        raise ImportRefused(f"{file_name}: {uploads.WHATNOT_TOGETHER}")
    if not ebay_payout.looks_like(decode(data)):
        raise ImportRefused(f"{file_name}: Sabo reads eBay payout CSVs here. Nothing was imported.")

    # The copy is kept only once the payout fits the line, so a refused file leaves nothing in files/uploads.
    upload = uploads.import_upload(
        session, user, data, file_name, files_dir=None, expected_kind="ebay_payout", find_deposit=_deposit_is(line)
    )
    payouts = upload.payouts
    payout = next((p for p in payouts if p.net_cents == line.amount_cents), None)
    if payout is None:
        found = ", ".join(f"{p.payout_ref} {dollars(p.net_cents)}" for p in payouts)
        raise BookkeepingError(
            f"No payout in {file_name} comes to this line's {dollars(line.amount_cents)} (found {found}). "
            "Nothing was imported."
        )
    uploads.keep_copy(data, upload.stored_name, files_dir)
    if line.status == FeedLineStatus.RECONCILED:  # the import matched it already: the payout ID is in the text
        return PayoutReconcileResult(True, payout)
    if payout.status != PayoutStatus.POSTED:
        return PayoutReconcileResult(False, payout)
    feeds.match_line(session, user, line, [payout.entry_id])
    return PayoutReconcileResult(True, payout)
