"""/api/workers: the people who work for the business, and what contractors were paid (#434)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import EntryStatus, Worker, WorkerKind, WorkerPayment
from ..services import accounts as acct
from ..services import workers
from .events import PaymentIn

router = APIRouter(prefix="/api/workers", tags=["workers"])


class WorkerIn(BaseModel):
    """``earlier_cents``: what a contractor was paid in ``earlier_year`` before it was logged here."""

    name: str = Field(max_length=80)
    kind: WorkerKind
    started_on: date | None = None
    ended_on: date | None = None
    user_id: int | None = None
    w9_on: date | None = None
    earlier_year: int | None = Field(default=None, ge=2000, le=2100)
    earlier_cents: int = 0

    def to_service(self) -> workers.Details:
        return workers.Details(**self.model_dump())


class WorkerOut(WorkerIn):
    id: int

    @classmethod
    def of(cls, worker: Worker) -> WorkerOut:
        return cls(id=worker.id, **{name: getattr(worker, name) for name in WorkerIn.model_fields})


class PaidOut(BaseModel):
    """``waits``: the entry is a draft, so it isn't in the totals yet."""

    id: int
    paid_on: date
    cents: int
    what_for: str
    paid_with: str
    reported_by_others: bool
    waits: bool
    entry_id: int

    @classmethod
    def of(cls, session: DbSession, payment: WorkerPayment) -> PaidOut:
        return cls(
            id=payment.id,
            paid_on=payment.entry.entry_date,
            cents=payment.entry.debit_total_cents,
            what_for=payment.what_for,
            paid_with=acct.payment_name(session, acct.PaymentMethod(payment.paid_with)),
            reported_by_others=payment.reported_by_others,
            waits=payment.entry.status == EntryStatus.DRAFT,
            entry_id=payment.entry_id,
        )


class ContractorOut(BaseModel):
    """``counts_cents`` is what counts for a 1099-NEC: all but what a card company, PayPal or Venmo reports."""

    worker_id: int
    total_cents: int
    reported_by_others_cents: int
    counts_cents: int
    needs_1099: bool
    payments: list[PaidOut]


class WorkersOut(BaseModel):
    """``limit_checked``: the limit is the IRS's for this year, and not the one of an earlier year."""

    workers: list[WorkerOut]
    year: int
    limit_cents: int
    limit_checked: bool
    contractors: list[ContractorOut]


class PayIn(BaseModel):
    paid_on: date
    amount_cents: int
    payment: PaymentIn
    what_for: str = Field(default="", max_length=80)
    reported_by_others: bool | None = None  # None goes by how it was paid
    post_now: bool = False


@router.get("")
def list_workers(year: int, session: DbSession, user: CurrentUser) -> WorkersOut:
    limit = workers.limit_cents(year)
    return WorkersOut(
        workers=[WorkerOut.of(worker) for worker in workers.all_workers(session)],
        year=year,
        limit_cents=limit,
        limit_checked=year <= workers.LAST_CHECKED_YEAR,
        contractors=[
            ContractorOut(
                worker_id=paid.worker.id,
                total_cents=paid.total_cents,
                reported_by_others_cents=paid.reported_by_others_cents,
                counts_cents=paid.counts_cents,
                needs_1099=paid.counts_cents >= limit,
                payments=[PaidOut.of(session, payment) for payment in paid.payments],
            )
            for paid in workers.paid_in(session, year)
        ],
    )


@router.post("")
def add_worker(body: WorkerIn, session: DbSession, user: CurrentUser) -> WorkerOut:
    worker = workers.add(session, user, body.to_service())
    session.commit()
    return WorkerOut.of(worker)


@router.put("/{worker_id}")
def change_worker(worker_id: int, body: WorkerIn, session: DbSession, user: CurrentUser) -> WorkerOut:
    worker = workers.change(session, user, worker_id, body.to_service())
    session.commit()
    return WorkerOut.of(worker)


@router.delete("/{worker_id}")
def remove_worker(worker_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    workers.remove(session, user, worker_id)
    session.commit()
    return {"removed": True}


@router.post("/{worker_id}/payments")
def pay(worker_id: int, body: PayIn, session: DbSession, user: CurrentUser) -> PaidOut:
    payment = workers.pay(
        session,
        user,
        worker_id,
        paid_on=body.paid_on,
        amount_cents=body.amount_cents,
        payment_method=body.payment.method,
        partner=body.payment.partner,
        personal_choice=body.payment.personal_choice,
        what_for=body.what_for,
        reported_by_others=body.reported_by_others,
        post_now=body.post_now,
    )
    session.commit()
    return PaidOut.of(session, payment)


@router.delete("/payments/{payment_id}")
def undo_payment(payment_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    workers.undo_payment(session, user, payment_id)
    session.commit()
    return {"undone": True}
