"""The totals of each pay run (#434), as a payroll company worked them out. CARDLOT works out no payroll and pays
nobody.

The business pays the gross pay plus its own taxes. The workers get the net pay, and the rest goes to the tax offices.
Payroll companies mostly take these two amounts as two withdrawals, so each is an entry of its own, which its bank line
then matches.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import EntrySource, EntryStatus, JournalEntry, PayRun, User
from ..money import dollars
from ..permissions import Permission, require
from . import accounts as acct
from .booking import book
from .chart import account_id_to_book
from .ledger import LineInput
from .replace_entry import take_back

# A chart of its own may lack these, so they are added with the first pay run.
ACCOUNTS = frozenset({acct.WAGES, acct.PAYROLL_TAXES})
WORDS = "log a pay run"


@dataclass(frozen=True)
class Totals:
    """``held_back_cents``: taxes, and anything else the workers don't get themselves."""

    gross_cents: int
    held_back_cents: int
    employer_tax_cents: int

    @property
    def net_cents(self) -> int:
        return self.gross_cents - self.held_back_cents

    @property
    def taxes_cents(self) -> int:
        return self.held_back_cents + self.employer_tax_cents


def log(
    session: Session,
    user: User | None,
    totals: Totals,
    *,
    paid_on: date,
    payment_method: acct.PaymentMethod,
    taxes_on: date | None = None,
    one_withdrawal: bool = False,
    post_now: bool = False,
) -> PayRun:
    """``taxes_on``: the day the taxes leave the bank, when it is another one. With ``one_withdrawal`` the bank shows
    one amount for the pay and the taxes together."""
    require(user, WORDS, Permission.KEEP_BOOKS)
    _check(session, totals, paid_on, payment_method)
    wages_id, taxes_id = (account_id_to_book(session, code) for code in (acct.WAGES, acct.PAYROLL_TAXES))
    paid_from_id = acct.payment_account_id(session, payment_method)

    def booked(day: date, words: str, wages: int, taxes: int) -> JournalEntry:
        lines = [
            LineInput(wages_id, debit_cents=wages, description=words),
            LineInput(taxes_id, debit_cents=taxes, description="Employer's taxes"),
            LineInput(paid_from_id, credit_cents=wages + taxes, description=words),
        ]
        reference = f"Pay run {paid_on.isoformat()}: {words.lower()}"
        return book(
            session,
            user,
            entry_date=day,
            reference=reference,
            source=EntrySource.EXPENSE,
            lines=lines,
            post_now=post_now,
        )

    run = PayRun(
        gross_cents=totals.gross_cents,
        held_back_cents=totals.held_back_cents,
        employer_tax_cents=totals.employer_tax_cents,
    )
    if one_withdrawal or not totals.taxes_cents:
        run.entry = booked(paid_on, "Pay and taxes", totals.gross_cents, totals.employer_tax_cents)
    else:
        run.entry = booked(paid_on, "Net pay", totals.net_cents, 0)
        run.taxes_entry = booked(taxes_on or paid_on, "Taxes", totals.held_back_cents, totals.employer_tax_cents)
    session.add(run)
    session.flush()
    audit.log(session, user, "pay_run.log", "pay_run", run.id, _in_words(run))
    return run


def undo(session: Session, user: User | None, pay_run_id: int) -> None:
    require(user, WORDS, Permission.KEEP_BOOKS)
    run = session.get(PayRun, pay_run_id)
    if run is None:
        raise NotFound("This pay run is gone already.")
    entries = [entry for entry in (run.entry, run.taxes_entry) if entry and entry.reversed_by_entry_id is None]
    audit.log(session, user, "pay_run.undo", "pay_run", run.id, _in_words(run))
    session.delete(run)
    session.flush()
    for entry in entries:
        take_back(session, user, entry)


def runs_between(session: Session, first: date, last: date) -> list[PayRun]:
    """The ones that stand, newest first, drafts too. One with only one of its entries reversed by hand in the books is
    among them, so that the other can be undone."""
    query = (
        select(PayRun)
        .join(PayRun.entry)
        .where(
            or_(JournalEntry.reversed_by_entry_id.is_(None), PayRun.taxes_entry.has(reversed_by_entry_id=None)),
            JournalEntry.entry_date.between(first, last),
        )
        .options(joinedload(PayRun.entry), joinedload(PayRun.taxes_entry))
        .order_by(JournalEntry.entry_date.desc(), PayRun.id.desc())
    )
    return list(session.scalars(query))


def waits(run: PayRun) -> bool:
    """A part of it is still a draft."""
    return EntryStatus.DRAFT in {entry.status for entry in (run.entry, run.taxes_entry) if entry}


def half_reversed(run: PayRun) -> bool:
    return any(entry.reversed_by_entry_id for entry in (run.entry, run.taxes_entry) if entry)


def counts(run: PayRun) -> bool:
    """All of it is in the books."""
    return not waits(run) and not half_reversed(run)


def totals_of(runs: list[PayRun]) -> Totals:
    return Totals(
        sum(run.gross_cents for run in runs),
        sum(run.held_back_cents for run in runs),
        sum(run.employer_tax_cents for run in runs),
    )


def _in_words(run: PayRun) -> str:
    return f"{run.entry.entry_date.isoformat()}, gross pay {dollars(run.gross_cents)}"


def _check(session: Session, totals: Totals, paid_on: date, payment_method: acct.PaymentMethod) -> None:
    if payment_method == acct.PaymentMethod.PARTNER_PERSONAL:
        raise BookkeepingError("A pay run is paid from an account of the business.")
    if totals.gross_cents <= 0 or min(totals.held_back_cents, totals.employer_tax_cents) < 0:
        raise BookkeepingError("The gross pay must be above zero, and the taxes can't be below it.")
    if totals.held_back_cents >= totals.gross_cents:
        raise BookkeepingError("More is held back than the gross pay, so nobody would get anything. Check the amounts.")
    for run in runs_between(session, paid_on, paid_on):
        if totals_of([run]) == totals:
            raise BookkeepingError(f"The pay run of {paid_on.isoformat()} with these amounts is logged already.")
