"""The people who work for the business and don't own it, and what contractors were paid (#434): Operations › Workers.

A payment to a contractor is an expense like any other, with who it went to. The accountant's list says who may need a
1099-NEC: the totals go by calendar year, also for a business whose own year ends in another month. CARDLOT files
nothing, works out no payroll, and keeps no Social Security or tax ID numbers.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Account, EntryStatus, JournalEntry, User, Worker, WorkerKind, WorkerPayment
from ..money import fmt
from ..permissions import Permission, require
from . import accounts as acct
from . import commission, expenses, worker_debts
from .expense_kinds import ExpenseCategory
from .replace_entry import take_back
from .report_files import Table

# From this much in a calendar year a contractor gets a 1099-NEC, by the first year it counts for. From 2027 the IRS
# may raise it with inflation: https://www.irs.gov/instructions/i1099mec. Look there each December and add the year.
LIMITS = {2020: 600_00, 2026: 2_000_00}
LAST_CHECKED_YEAR = 2026
REPORTED_BY_OTHERS = (acct.PaymentMethod.PAYPAL, acct.PaymentMethod.VENMO)
NAME_LENGTH = Worker.name.type.length
WHAT_FOR_LENGTH = WorkerPayment.what_for.type.length


@dataclass(frozen=True)
class Details:
    """What is typed about a worker."""

    name: str
    kind: WorkerKind
    started_on: date | None = None
    ended_on: date | None = None
    user_id: int | None = None
    w9_on: date | None = None
    earlier_year: int | None = None
    earlier_cents: int = 0
    commission_basis_points: int = 0


@dataclass
class PaidInYear:
    """One contractor in one calendar year. Only what is posted is in the totals."""

    worker: Worker
    payments: list[WorkerPayment] = field(default_factory=list)  # newest first, drafts too
    total_cents: int = 0
    reported_by_others_cents: int = 0

    @property
    def counts_cents(self) -> int:
        return self.total_cents - self.reported_by_others_cents


def limit_cents(year: int) -> int:
    return LIMITS[max((first for first in LIMITS if first <= year), default=min(LIMITS))]


def all_workers(session: Session) -> list[Worker]:
    return list(session.scalars(select(Worker).order_by(func.lower(Worker.name))))


def add(session: Session, user: User | None, details: Details) -> Worker:
    require(user, "keep the list of workers", Permission.KEEP_BOOKS)
    worker = Worker()
    _save(session, worker, details)
    session.add(worker)
    session.flush()
    audit.log(session, user, "worker.add", "worker", worker.id, f"{worker.name}, {worker.kind.value}")
    return worker


def change(session: Session, user: User | None, worker_id: int, details: Details) -> Worker:
    require(user, "keep the list of workers", Permission.KEEP_BOOKS)
    worker = load(session, worker_id)
    if details.kind != worker.kind and _payments(session, worker_id=worker_id):
        raise BookkeepingError(
            f"{worker.name} has payments as a {worker.kind.value}. Add them again, with a slightly different name."
        )
    _save(session, worker, details)
    session.flush()
    audit.log(session, user, "worker.change", "worker", worker.id, f"{worker.name}, {worker.kind.value}")
    return worker


def remove(session: Session, user: User | None, worker_id: int) -> None:
    """Only someone added by mistake. Who was paid stays, with their last day."""
    require(user, "keep the list of workers", Permission.KEEP_BOOKS)
    worker = load(session, worker_id)
    if session.scalar(select(WorkerPayment.id).where(WorkerPayment.worker_id == worker_id).limit(1)):
        raise BookkeepingError(f"{worker.name} has payments, so they stay on the list. Give them a last day instead.")
    if worker_debts.used(session, worker):
        raise BookkeepingError(f"{worker.name} has drives or expenses, so they stay. Give them a last day instead.")
    session.delete(worker)
    audit.log(session, user, "worker.delete", "worker", worker.id, worker.name)


def load(session: Session, worker_id: int) -> Worker:
    worker = session.get(Worker, worker_id)
    if worker is None:
        raise NotFound("This worker isn't on the list any more.")
    return worker


def pay(
    session: Session,
    user: User | None,
    worker_id: int,
    *,
    paid_on: date,
    amount_cents: int,
    payment_method: acct.PaymentMethod,
    what_for: str,
    partner: str | None = None,
    personal_choice: acct.PersonalPaymentChoice | None = None,
    reported_by_others: bool | None = None,
    post_now: bool = False,
) -> WorkerPayment:
    """``reported_by_others``: None goes by how it was paid."""
    require(user, "log what a contractor is paid", Permission.KEEP_BOOKS)
    worker = load(session, worker_id)
    if worker.kind != WorkerKind.CONTRACTOR:
        raise BookkeepingError(f"{worker.name} is an employee, so their pay goes through payroll.")
    what_for = " ".join(what_for.split())[:WHAT_FOR_LENGTH]
    entry = expenses.record_expense(
        session,
        user,
        entry_date=paid_on,
        reference=f"Contractor: {worker.name}",
        category=ExpenseCategory.PAID_HELP,
        amount_cents=amount_cents,
        payment_method=payment_method,
        partner=partner,
        personal_choice=personal_choice,
        description=what_for or f"Paid to {worker.name}",
        post_now=post_now,
    )
    if reported_by_others is None:
        reported_by_others = is_reported_by_others(session, payment_method)
    payment = WorkerPayment(
        worker=worker,
        entry=entry,
        what_for=what_for,
        paid_with=payment_method.value,
        reported_by_others=reported_by_others,
    )
    session.add(payment)
    session.flush()
    return payment


def is_reported_by_others(session: Session, method: acct.PaymentMethod) -> bool:
    if method.money_account_id is None:
        return method in REPORTED_BY_OTHERS
    account = session.get(Account, method.money_account_id)
    return account is not None and account.is_credit_card


def undo_payment(session: Session, user: User | None, payment_id: int) -> None:
    require(user, "log what a contractor is paid", Permission.KEEP_BOOKS)
    payment = session.get(WorkerPayment, payment_id)
    if payment is None:
        raise NotFound("This payment is gone already.")
    entry = payment.entry
    session.delete(payment)
    session.flush()
    take_back(session, user, entry)


def paid_in(session: Session, year: int) -> list[PaidInYear]:
    """Every contractor, also who wasn't paid that year."""
    found = {worker.id: PaidInYear(worker) for worker in all_workers(session) if worker.kind == WorkerKind.CONTRACTOR}
    for payment in _payments(session, first=date(year, 1, 1), last=date(year, 12, 31)):
        theirs = found[payment.worker_id]
        theirs.payments.append(payment)
        if payment.entry.status != EntryStatus.DRAFT:
            theirs.total_cents += payment.entry.debit_total_cents
            if payment.reported_by_others:
                theirs.reported_by_others_cents += payment.entry.debit_total_cents
    for theirs in found.values():
        if theirs.worker.earlier_year == year:
            theirs.total_cents += theirs.worker.earlier_cents
    return list(found.values())


def contractor_list(session: Session, year: int) -> Table | None:
    """For the accountant. None when nobody was paid that year."""
    limit = limit_cents(year)
    paid = [each for each in paid_in(session, year) if each.total_cents]
    if not paid:
        return None
    rows = [
        [
            each.worker.name,
            fmt(each.total_cents),
            fmt(each.reported_by_others_cents),
            fmt(each.counts_cents),
            "Yes" if each.counts_cents >= limit else "No",
            each.worker.w9_on.isoformat() if each.worker.w9_on else "Missing",
        ]
        for each in paid
    ]
    return [
        [
            f"Contractor, paid in {year}",
            "Paid",
            "Of it by card, PayPal or Venmo",
            "Counts for a 1099-NEC",
            f"{fmt(limit)} or more",
            "W-9 on file since",
        ],
        *rows,
        ["Total", *(fmt(total) for total in _totals(paid)), "", ""],
        *([note, "", "", "", "", ""] for note in _notes(year)),
    ]


def _totals(paid: Iterable[PaidInYear]) -> list[int]:
    paid = list(paid)
    return [
        sum(each.total_cents for each in paid),
        sum(each.reported_by_others_cents for each in paid),
        sum(each.counts_cents for each in paid),
    ]


def _notes(year: int) -> list[str]:
    notes = ["A contractor that is a corporation usually gets none: their W-9 says so."]
    if year > LAST_CHECKED_YEAR:
        notes.append(f"The limit is the one for {LAST_CHECKED_YEAR}. Check irs.gov: it can change each year.")
    return notes


def _payments(
    session: Session, *, worker_id: int | None = None, first: date | None = None, last: date | None = None
) -> list[WorkerPayment]:
    """The ones that stand, newest first."""
    query = select(WorkerPayment).join(WorkerPayment.entry).where(JournalEntry.reversed_by_entry_id.is_(None))
    if worker_id is not None:
        query = query.where(WorkerPayment.worker_id == worker_id)
    if first is not None and last is not None:
        query = query.where(JournalEntry.entry_date.between(first, last))
    entries = joinedload(WorkerPayment.entry).selectinload(JournalEntry.lines)
    newest = (JournalEntry.entry_date.desc(), WorkerPayment.id.desc())
    return list(session.scalars(query.options(entries).order_by(*newest)))


def _save(session: Session, worker: Worker, details: Details) -> None:
    name = " ".join(details.name.split())
    if not name or len(name) > NAME_LENGTH:
        raise BookkeepingError(f"Give the worker a name of at most {NAME_LENGTH} characters.")
    same_name = select(Worker.id).where(func.lower(Worker.name) == name.lower(), Worker.id.is_not(worker.id))
    if session.scalar(same_name):
        raise BookkeepingError(f"{name} is on the list already.")
    if details.started_on and details.ended_on and details.ended_on < details.started_on:
        raise BookkeepingError("The last day can't be before the first.")
    if details.earlier_cents < 0 or (details.earlier_cents > 0) != (details.earlier_year is not None):
        raise BookkeepingError("For what they were paid before, say both the year and the amount.")
    if details.user_id is not None:
        if session.get(User, details.user_id) is None:
            raise NotFound("That login does not exist.")
        if session.scalar(select(Worker.id).where(Worker.user_id == details.user_id, Worker.id.is_not(worker.id))):
            raise BookkeepingError("That login is another worker's.")
    if not 0 <= details.commission_basis_points <= commission.BASIS_POINTS:
        raise BookkeepingError("A commission is between 0% and 100%.")
    if details.commission_basis_points and details.user_id is None:
        raise BookkeepingError("For a commission, pick their login: their sales are the ones saved with it.")
    is_contractor = details.kind == WorkerKind.CONTRACTOR
    worker.name, worker.kind = name, details.kind
    worker.started_on, worker.ended_on = details.started_on, details.ended_on
    worker.user_id = details.user_id
    worker.commission_basis_points = details.commission_basis_points
    worker.w9_on = details.w9_on if is_contractor else None
    worker.earlier_year = details.earlier_year if is_contractor else None
    worker.earlier_cents = details.earlier_cents if is_contractor else 0
