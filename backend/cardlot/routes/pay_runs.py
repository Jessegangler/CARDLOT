"""/api/workers/pay-runs: the totals of each pay run, typed or from the payroll company's file (#434)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, UploadFile
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..imports.pay_run import PayRunTotals, read_pay_runs
from ..models import PayRun
from ..services import accounts as acct
from ..services import pay_runs

router = APIRouter(prefix="/api/workers/pay-runs", tags=["workers"])


class AmountsOut(BaseModel):
    gross_cents: int
    held_back_cents: int
    employer_tax_cents: int
    net_cents: int

    @classmethod
    def of(cls, totals: pay_runs.Totals | PayRun) -> AmountsOut:
        return cls(**{name: getattr(totals, name) for name in AmountsOut.model_fields})


class PayRunOut(AmountsOut):
    """``taxes_on`` is None when the taxes went with the pay. ``waits``: a draft, so not in the totals yet."""

    id: int
    paid_on: date
    taxes_on: date | None
    waits: bool
    half_reversed: bool

    @classmethod
    def of(cls, run: PayRun) -> PayRunOut:
        return cls(
            **AmountsOut.of(run).model_dump(),
            id=run.id,
            paid_on=run.entry.entry_date,
            taxes_on=run.taxes_entry.entry_date if run.taxes_entry else None,
            waits=pay_runs.waits(run),
            half_reversed=pay_runs.half_reversed(run),
        )


class PayRunsOut(BaseModel):
    runs: list[PayRunOut]
    total: AmountsOut


class PayRunIn(BaseModel):
    paid_on: date
    taxes_on: date | None = None
    gross_cents: int
    held_back_cents: int
    employer_tax_cents: int
    payment_method: acct.PaymentMethod
    one_withdrawal: bool = False
    post_now: bool = False


class ReadOut(BaseModel):
    """What a file says. None is what it doesn't say."""

    paid_on: date | None
    gross_cents: int
    held_back_cents: int
    employer_tax_cents: int | None

    @classmethod
    def of(cls, totals: PayRunTotals) -> ReadOut:
        return cls(**{name: getattr(totals, name) for name in ReadOut.model_fields})


@router.get("")
def list_pay_runs(year: int, session: DbSession, _user: CurrentUser) -> PayRunsOut:
    runs = pay_runs.runs_between(session, date(year, 1, 1), date(year, 12, 31))
    booked = [run for run in runs if pay_runs.counts(run)]
    return PayRunsOut(runs=[PayRunOut.of(run) for run in runs], total=AmountsOut.of(pay_runs.totals_of(booked)))


@router.post("")
def log_pay_run(body: PayRunIn, session: DbSession, user: CurrentUser) -> PayRunOut:
    run = pay_runs.log(
        session,
        user,
        pay_runs.Totals(body.gross_cents, body.held_back_cents, body.employer_tax_cents),
        paid_on=body.paid_on,
        payment_method=body.payment_method,
        taxes_on=body.taxes_on,
        one_withdrawal=body.one_withdrawal,
        post_now=body.post_now,
    )
    session.commit()
    return PayRunOut.of(run)


@router.post("/file")
async def read_file(file: UploadFile, _user: CurrentUser) -> list[ReadOut]:
    """The totals in the file, to look at before they are logged. The file isn't kept: it has what each person earns."""
    return [ReadOut.of(totals) for totals in read_pay_runs(await file.read(), file.filename or "The file")]


@router.delete("/{pay_run_id}")
def undo_pay_run(pay_run_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    pay_runs.undo(session, user, pay_run_id)
    session.commit()
    return {"undone": True}
