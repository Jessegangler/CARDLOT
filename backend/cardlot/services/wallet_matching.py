"""What Reconcile knows about PayPal and Venmo lines (#145): which fee belongs to which payment, and which two lines are
one transfer between our own accounts.

The danger here is counting money twice: a fee typed with the sale and again from the statement, or a transfer booked
once from each side. ``feeds.py`` asks these functions before it suggests, matches or books a line.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..imports.wallet import FEE, GROSS, LineRole
from ..models import (
    HISTORY_SOURCES,
    Account,
    Channel,
    EntrySource,
    EntryStatus,
    FeedLine,
    FeedLineStatus,
    FeedMatch,
    JournalEntry,
    Sale,
    User,
)
from ..money import dollars
from . import accounts as acct
from . import sales
from .reports import PROFIT_AND_LOSS_KINDS

# A withdrawal can take a weekend and a holiday to reach the bank.
TRANSFER_WINDOW = timedelta(days=7)
FEE_ACCOUNT_BY_WALLET = {
    acct.ACCOUNT_BY_PAYMENT_METHOD[method]: code for method, code in acct.FEE_ACCOUNT_BY_PAYMENT_METHOD.items()
}


def fee_account_id(session: Session, line: FeedLine) -> int | None:
    code = FEE_ACCOUNT_BY_WALLET.get(line.account.name)
    return acct.find_account_id(session, code) if code else None


def other_half(session: Session, line: FeedLine) -> FeedLine | None:
    """The fee of a payment, or the payment of a fee: the statement gave both in one row."""
    row_key, _, part = line.dedup_key.rpartition("|")
    if part not in (GROSS, FEE) or line.account.name not in FEE_ACCOUNT_BY_WALLET:
        return None
    other_key = f"{row_key}|{FEE if part == GROSS else GROSS}"
    return session.scalars(select(FeedLine).where(FeedLine.dedup_key == other_key)).first()


def half_in_same_entry(session: Session, line: FeedLine, entry: JournalEntry) -> FeedLine | None:
    """A sale saved with its fee has both in one entry, $48 for a $50 payment and a $2 fee. Then the entry confirms
    both lines together; this is the other one."""
    half = other_half(session, line)
    if half is None or half.status != FeedLineStatus.UNMATCHED:
        return None
    fee_line = line if line.role == LineRole.FEE else half
    booked_fee = _net_on(entry, fee_account_id(session, line))
    covers_both = _net_on(entry, line.account_id) == line.amount_cents + half.amount_cents
    return half if covers_both and booked_fee == -fee_line.amount_cents else None


def may_suggest(session: Session, line: FeedLine, entry: JournalEntry) -> bool:
    """The same amount is not enough for a line the statement says more about. One click books what is suggested."""
    if line.role == LineRole.TRANSFER:
        return all(booked.account.is_money_account for booked in entry.lines)
    if line.role == LineRole.FEE:
        half = other_half(session, line)
        if half is not None and half.status == FeedLineStatus.UNMATCHED:
            return half_in_same_entry(session, line, entry) is not None
        sale = _sale_paid_by(session, half)
        if sale is not None:
            return entry.id == sale.fee_entry_id
        return _net_on(entry, fee_account_id(session, line)) != 0
    if _is_payment_in_statement(line):  # a buyer's $50 is not the $50 we moved from the bank that same week
        return entry.source != EntrySource.TRANSFER
    return True


def _is_payment_in_statement(line: FeedLine) -> bool:
    """A live feed says nothing about what its lines are, so there a transfer can still be suggested."""
    return line.account.name in FEE_ACCOUNT_BY_WALLET and line.dedup_key.endswith(f"|{GROSS}") and not line.role


def sale_fee_entry(session: Session, line: FeedLine) -> JournalEntry | None:
    """The fee a person typed after the sale, whatever day they dated it."""
    if line.role != LineRole.FEE:
        return None
    sale = _sale_paid_by(session, other_half(session, line))
    if sale is None or sale.fee_entry_id is None:
        return None
    return session.get(JournalEntry, sale.fee_entry_id)


def transfer_account_id(session: Session, line: FeedLine) -> int | None:
    """The other account, when this line is one side of a transfer: the statement says so, or it is the other side of a
    PayPal or Venmo transfer that isn't booked yet."""
    if line.role == LineRole.TRANSFER:
        return acct.find_account_id(session, acct.BUSINESS_BANK)
    if line.account_id != acct.find_account_id(session, acct.BUSINESS_BANK):
        return None
    sides = session.scalars(
        select(FeedLine).where(
            FeedLine.role == LineRole.TRANSFER,
            FeedLine.status == FeedLineStatus.UNMATCHED,
            FeedLine.amount_cents == -line.amount_cents,
            FeedLine.line_date.between(line.line_date - TRANSFER_WINDOW, line.line_date + TRANSFER_WINDOW),
        )
    ).all()
    nearest = min(sides, key=lambda side: abs((side.line_date - line.line_date).days), default=None)
    return nearest.account_id if nearest else None


def waits_for_other_side(session: Session, entry: JournalEntry, account_id: int) -> bool:
    """A transfer that one account's statement confirmed, and this account's not yet. Without this the second line would
    find nothing to match and be booked as another transfer."""
    if (
        entry.source != EntrySource.TRANSFER
        or entry.status not in (EntryStatus.RECONCILED, EntryStatus.LOCKED)
        or entry.reversed_by_entry_id is not None
    ):
        return False
    from_here = (
        select(FeedMatch.id).join(FeedLine).where(FeedMatch.entry_id == entry.id, FeedLine.account_id == account_id)
    )
    return session.scalars(from_here).first() is None


def require_right_accounts(session: Session, line: FeedLine, account_ids: Iterable[int]) -> None:
    """Refuses to book a line in a way that would count money twice."""
    if line.role == LineRole.TRANSFER:
        kinds = {session.get(Account, account_id).kind for account_id in account_ids}
        if kinds & set(PROFIT_AND_LOSS_KINDS):
            raise BookkeepingError(
                "This is money between PayPal or Venmo and the bank, never income or an expense. Use Transfer."
            )
    if line.role == LineRole.FEE:
        half = other_half(session, line)
        if half is not None and half.status == FeedLineStatus.UNMATCHED:
            raise BookkeepingError(
                f"First match or book the payment of {dollars(half.amount_cents)} this fee was kept from. "
                "The fee may be in the books with it."
            )


def require_transfer_entries(session: Session, line: FeedLine, entries: Sequence[JournalEntry]) -> None:
    """The history from another program stays as it was booked, so its journals can be matched whatever they are."""
    booked_here = [entry for entry in entries if entry.source not in HISTORY_SOURCES]
    if line.role == LineRole.TRANSFER:
        require_right_accounts(session, line, {booked.account_id for entry in booked_here for booked in entry.lines})


def book_fee_on_sale(session: Session, user: User | None, line: FeedLine, account_id: int) -> JournalEntry | None:
    """The fee of one of our own sales goes on the sale, so its profit counts it and nobody is asked to type it again.
    None when it isn't such a fee."""
    if line.role != LineRole.FEE or line.amount_cents >= 0 or account_id != fee_account_id(session, line):
        return None
    sale = _sale_paid_by(session, other_half(session, line))
    if sale is None or sale.fee_cents == 0:
        return None
    if sale.fee_cents is not None:
        raise BookkeepingError(
            f"This sale has a fee of {dollars(sale.fee_cents)} in the books already. Match this line to that entry, or "
            "undo that entry first."
        )
    return sales.add_fee(session, user, sale, -line.amount_cents, line.line_date, post_now=True)


def _sale_paid_by(session: Session, payment: FeedLine | None) -> Sale | None:
    """The direct sale a payment line was matched to."""
    if payment is None:
        return None
    return session.scalars(
        select(Sale)
        .join(FeedMatch, FeedMatch.entry_id == Sale.entry_id)
        .where(
            FeedMatch.feed_line_id == payment.id,
            Sale.channel == Channel.DIRECT,
            Sale.payment_method.in_([method.value for method in acct.FEE_ACCOUNT_BY_PAYMENT_METHOD]),
        )
    ).first()


def _net_on(entry: JournalEntry, account_id: int | None) -> int:
    return sum(line.debit_cents - line.credit_cents for line in entry.lines if line.account_id == account_id)
