"""What the table at a card show cost (#235): an expense that is in the books already, linked to its show by a person.

The expense itself never changes. Nothing is linked by itself: the ones near the date are only suggested.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Account, CardShow, JournalEntry, JournalLine, User
from ..permissions import Permission, require
from .expenses import ACCOUNT_BY_CATEGORY, ExpenseCategory
from .reports import BOOKED_STATUSES

# The account also holds licenses, so a person says which one is the table fee.
FEE_ACCOUNT = ACCOUNT_BY_CATEGORY[ExpenseCategory.BOOTH_AND_TABLE_FEES]
MOST_SUGGESTED = 5


@dataclass(frozen=True)
class TableFee:
    entry_id: int
    entry_date: date
    reference: str
    cents: int


def table_fee(session: Session, show: CardShow) -> TableFee | None:
    """None too when the linked expense was reversed since: then it is no longer in the books."""
    if show.table_fee_entry_id is None:
        return None
    return next(iter(_fees(session, JournalEntry.id == show.table_fee_entry_id)), None)


def suggestions(session: Session, show: CardShow) -> list[TableFee]:
    """The fees no show has yet, the nearest to the show's date first. A table is often paid for months before."""
    taken = select(CardShow.table_fee_entry_id).where(CardShow.table_fee_entry_id.is_not(None))
    fees = _fees(session, JournalEntry.id.not_in(taken))
    return sorted(fees, key=lambda fee: abs(fee.entry_date - show.show_date))[:MOST_SUGGESTED]


def link(session: Session, user: User | None, show: CardShow, entry_id: int | None) -> None:
    """Without an ``entry_id`` the link goes away. The expense stays in the books either way."""
    require(user, "link a table fee", Permission.KEEP_BOOKS)
    if entry_id == show.table_fee_entry_id:
        return
    if entry_id is None:
        audit.log(session, user, "card_show.no_table_fee", "card_show", show.id, show.name)
    else:
        fee = next(iter(_fees(session, JournalEntry.id == entry_id)), None)
        if fee is None:
            raise BookkeepingError("That expense isn't a table fee in the books.")
        other = session.scalars(select(CardShow).where(CardShow.table_fee_entry_id == entry_id)).first()
        if other is not None:
            raise BookkeepingError(f"That expense is the table fee of {other.name} already.")
        audit.log(session, user, "card_show.table_fee", "card_show", show.id, f"{show.name}, {fee.cents} cents")
    show.table_fee_entry_id = entry_id
    session.flush()


def _fees(session: Session, wanted: ColumnElement[bool]) -> list[TableFee]:
    cents = func.sum(JournalLine.debit_cents - JournalLine.credit_cents)
    rows = session.execute(
        select(JournalEntry.id, JournalEntry.entry_date, JournalEntry.reference, cents)
        .join(JournalLine, JournalLine.entry_id == JournalEntry.id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(
            wanted,
            Account.books_as == FEE_ACCOUNT,
            JournalEntry.status.in_(BOOKED_STATUSES),
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.reverses_entry_id.is_(None),
        )
        .group_by(JournalEntry.id)
        .having(cents > 0)
        .order_by(JournalEntry.id)
    )
    return [TableFee(*row) for row in rows]
