"""What a renewal cost, on its way into the books (issue 234, part 3).

Nothing is booked by itself. While a renewed paper's cost waits, Reconcile suggests it on the bank line that looks
like it; the approver's OK books that line and puts the paper with it as its receipt. A cost paid another way, such as
from an owner's own pocket, is marked so on the paper. If neither happens within 30 days, one notice asks.
"""

from __future__ import annotations

import enum
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..imports.wallet import LineRole
from ..models import Document, FeedLine, FeedLineStatus, JournalEntry, User
from ..money import dollars
from ..permissions import Permission, require
from . import notifications, receipts
from .document_folders import folders_for
from .documents import document_path, document_to_change, newest_versions

# How far the bank line may be from what was expected: a late fee, or a card fee on top.
CLOSE_ENOUGH_PERCENT = 10
CLOSE_ENOUGH_CENTS = 200
# Paying often comes before the new paper does, and a check can take weeks to clear.
PAID_BEFORE, PAID_AFTER = timedelta(days=30), timedelta(days=60)
ASK_AFTER = timedelta(days=30)


class CostState(enum.StrEnum):
    NOTHING = ""  # not renewed here, or it cost nothing
    WAITING = "waiting"
    BOOKED = "booked"
    PAID_ANOTHER_WAY = "paid_another_way"


def state(document: Document) -> CostState:
    """An entry that was reversed no longer counts, so the cost waits again."""
    if document.renewed_on is None or not document.renewal_cost_cents:
        return CostState.NOTHING
    if document.cost_entry is not None and document.cost_entry.reversed_by_entry_id is None:
        return CostState.BOOKED
    return CostState.PAID_ANOTHER_WAY if document.cost_paid_another_way else CostState.WAITING


def waiting(session: Session) -> list[Document]:
    renewed = newest_versions().where(Document.renewed_on.is_not(None), Document.renewal_cost_cents > 0)
    return [each for each in session.scalars(renewed.order_by(Document.id)) if state(each) is CostState.WAITING]


def paper_paid_by(session: Session, line: FeedLine, user: User | None = None) -> Document | None:
    """The waiting paper that this bank line looks like, the nearest amount and then the nearest day first. With a
    ``user``, only from the folders they may open."""
    if line.amount_cents >= 0 or line.role != LineRole.PAYMENT:
        return None
    folders = folders_for(session, user) if user else None
    fitting = [each for each in waiting(session) if _fits(each, line) and (folders is None or each.folder in folders)]
    return min(fitting, key=lambda each: _distance(each, line), default=None)


def in_words(document: Document) -> str:
    """ "Sales tax license 2027": the paper's name with the year it now runs to."""
    name = Path(document.name).stem
    year = str(document.expires_on.year) if document.expires_on else ""
    return name if year in name else f"{name} {year}"


def paid_by_entry(
    session: Session, user: User, document_id: int, entry: JournalEntry, files_dir: Path | None
) -> Document:
    """This entry is the cost: it is remembered on the paper, and the paper goes with it as its receipt."""
    require(user, "book what a renewal cost", Permission.DOCUMENTS, Permission.POST)
    document = _waiting_paper(session, user, document_id)
    already_for = session.scalar(newest_versions().where(Document.cost_entry_id == entry.id))
    if already_for is not None:
        raise BookkeepingError(f"That entry is already what {already_for.name} cost.")
    document.cost_entry = entry
    _attach(session, user, document, entry, files_dir)
    audit.log(session, user, "document.cost", "document", document.id, f"{_cost_of(document)} is in the books")
    session.flush()
    return document


def book_entry(session: Session, user: User, document_id: int, entry_id: int, files_dir: Path | None) -> Document:
    """The same for an expense just logged, such as one an owner paid."""
    entry = session.get(JournalEntry, entry_id)
    if entry is None:
        raise NotFound(f"There is no entry number {entry_id}.")
    if entry.created_by_id != user.id:
        require(user, "use someone else's entry", Permission.KEEP_BOOKS)
    if entry.reversed_by_entry_id is not None:
        raise BookkeepingError("That entry was reversed.")
    return paid_by_entry(session, user, document_id, entry, files_dir)


def set_paid_another_way(session: Session, user: User, document_id: int, paid: bool) -> Document:
    """Reconcile stops suggesting it, or starts again."""
    require(user, "say how a renewal was paid", Permission.DOCUMENTS)
    if paid:
        document = _waiting_paper(session, user, document_id)
    else:
        document = document_to_change(session, document_id)
        if state(document) is not CostState.PAID_ANOTHER_WAY:
            return document
    document.cost_paid_another_way = paid
    said = "was paid another way" if paid else "waits for its payment again"
    audit.log(session, user, "document.cost", "document", document.id, f"{_cost_of(document)} {said}")
    session.flush()
    return document


def ask_about_unpaid(session: Session, today: date) -> int:
    """One notice for each renewal without a payment after 30 days. A bank line that only waits for its OK is a
    payment. Gives back how many were new."""
    late = [each for each in waiting(session) if not each.cost_asked and each.renewed_on + ASK_AFTER <= today]
    if not late:
        return 0
    unmatched = FeedLine.status == FeedLineStatus.UNMATCHED
    lines = list(session.scalars(select(FeedLine).where(unmatched, FeedLine.amount_cents < 0)))
    asked = 0
    for document in late:
        if any(line.role == LineRole.PAYMENT and _fits(document, line) for line in lines):
            continue
        document.cost_asked = True
        notifications.renewal_unpaid(session, document.name, dollars(document.renewal_cost_cents), document.folder)
        asked += 1
    session.flush()
    return asked


def _waiting_paper(session: Session, user: User, document_id: int) -> Document:
    document = document_to_change(session, document_id)
    if document.folder not in folders_for(session, user):
        raise NotFound(f"There is no document number {document_id}.")
    if state(document) is not CostState.WAITING:
        raise BookkeepingError(f"{document.name} doesn't wait for a payment any more. Open this page again.")
    return document


def _fits(document: Document, line: FeedLine) -> bool:
    off = abs(-line.amount_cents - document.renewal_cost_cents)
    close = max(CLOSE_ENOUGH_CENTS, document.renewal_cost_cents * CLOSE_ENOUGH_PERCENT // 100)
    # A cost under $2 would fit any small line.
    if off > min(close, document.renewal_cost_cents // 2):
        return False
    return document.renewed_on - PAID_BEFORE <= line.line_date <= document.renewed_on + PAID_AFTER


def _distance(document: Document, line: FeedLine) -> tuple[int, int, int]:
    off = abs(-line.amount_cents - document.renewal_cost_cents)
    return off, abs((line.line_date - document.renewed_on).days), document.id


def _attach(session: Session, user: User, document: Document, entry: JournalEntry, files_dir: Path | None) -> None:
    """A Word file, or one missing from the folder, can't be a receipt. The booking goes on without it."""
    try:
        data = document_path(document, files_dir).read_bytes()
    except NotFound:
        return
    if receipts.can_be_receipt(data):
        receipts.attach_receipt(session, user, entry, data, document.name, files_dir)


def _cost_of(document: Document) -> str:
    return f"{document.name}: the {dollars(document.renewal_cost_cents)} for renewing it"
