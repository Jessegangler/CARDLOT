"""What the business owes its workers for their own money (#434): expenses they paid, and drives in their own car. An
owner's go to 2220 Due to Member; a worker's go to 2000 Accounts Payable, and are paid back from there.

Forms and drives say who it was with a key: an owner's own (models.Owner.key), or ``worker:<id>``.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, NotFound
from ..models import Account, EntrySource, EntryStatus, JournalEntry, JournalLine, MileageLeg, User, Worker, WorkerDebt
from ..money import dollars
from ..permissions import Permission, require
from . import accounts as acct
from . import owner_accounts
from .booking import book
from .chart import account_id_to_book
from .ledger import LineInput

ACCOUNTS = frozenset({acct.ACCOUNTS_PAYABLE})
WORKER = "worker:"


@dataclass(frozen=True)
class Payee:
    """Somebody whose own money it was, and the account that says what they are owed."""

    name: str
    account_id: int
    worker: Worker | None = None


def key_of(worker: Worker) -> str:
    return f"{WORKER}{worker.id}"


def payee(session: Session, key: str) -> Payee:
    if not key.startswith(WORKER):
        owner = owner_accounts.owner_by_key(session, key)
        return Payee(owner.key, acct.account_id(session, acct.DUE_TO_MEMBER))
    number = key.removeprefix(WORKER)
    worker = session.get(Worker, int(number)) if number.isdecimal() else None
    if worker is None:
        raise NotFound("This worker isn't on the list any more.")
    return Payee(worker.name, account_id_to_book(session, acct.ACCOUNTS_PAYABLE), worker)


def names(session: Session) -> dict[str, str]:
    """Everybody who can drive or pay for something, by their key."""
    workers = {key_of(worker): worker.name for worker in session.scalars(select(Worker))}
    return {owner.key: owner.name for owner in owner_accounts.all_owners(session)} | workers


def remember(session: Session, to: Payee, entry: JournalEntry) -> None:
    """The account holds what all workers are owed, so each entry on it is kept with whose it is."""
    if to.worker is not None:
        session.add(WorkerDebt(worker=to.worker, entry=entry))
        session.flush()


def used(session: Session, worker: Worker) -> bool:
    drives = select(MileageLeg.id).where(MileageLeg.driver == key_of(worker)).limit(1)
    debts = select(WorkerDebt.id).where(WorkerDebt.worker_id == worker.id).limit(1)
    return any(session.scalar(query) is not None for query in (drives, debts))


def owed(session: Session) -> dict[int, int]:
    """What each worker is owed now, by their id. Drafts don't count, nor what was reversed."""
    return _sums(session, JournalEntry.status != EntryStatus.DRAFT)


def _waiting_pay_backs(session: Session, worker_id: int) -> int:
    """Pay-backs still to be approved, so that two drafts don't pay the same amount twice."""
    waiting = _sums(session, JournalEntry.status == EntryStatus.DRAFT, JournalLine.debit_cents > 0)
    return -waiting.get(worker_id, 0)


def _sums(session: Session, *which: ColumnElement[bool]) -> dict[int, int]:
    amounts = (
        select(WorkerDebt.worker_id, func.sum(JournalLine.credit_cents - JournalLine.debit_cents))
        .join(JournalEntry, JournalEntry.id == WorkerDebt.entry_id)
        .join(JournalLine, JournalLine.entry_id == JournalEntry.id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(
            Account.books_as == acct.ACCOUNTS_PAYABLE,
            *which,
            JournalEntry.reversed_by_entry_id.is_(None),
        )
        .group_by(WorkerDebt.worker_id)
    )
    return {worker_id: cents for worker_id, cents in session.execute(amounts)}


def pay_back(
    session: Session,
    user: User | None,
    worker_id: int,
    *,
    paid_on: date,
    amount_cents: int,
    payment_method: acct.PaymentMethod,
    post_now: bool = False,
) -> JournalEntry:
    require(user, "record pay-backs", Permission.KEEP_BOOKS)
    to = payee(session, f"{WORKER}{worker_id}")
    if payment_method == acct.PaymentMethod.PARTNER_PERSONAL:
        raise BookkeepingError("A worker is paid back from an account of the business.")
    waiting = _waiting_pay_backs(session, worker_id)
    left = owed(session).get(worker_id, 0) - waiting
    if not 0 < amount_cents <= left:
        drafts = f", besides {dollars(waiting)} in drafts for the approver" if waiting else ""
        raise BookkeepingError(f"{to.name} is owed {dollars(max(left, 0))}{drafts}. Pay back that or less.")
    words = f"Paid back to {to.name}"
    lines = [
        LineInput(to.account_id, debit_cents=amount_cents, description=words),
        LineInput(acct.payment_account_id(session, payment_method), credit_cents=amount_cents, description=words),
    ]
    entry = book(
        session,
        user,
        entry_date=paid_on,
        reference=words,
        source=EntrySource.EXPENSE,
        lines=lines,
        post_now=post_now,
    )
    remember(session, to, entry)
    return entry
