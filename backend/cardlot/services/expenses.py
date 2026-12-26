"""Expenses, mileage and other income (flowchart B6 A, B and D)."""

from __future__ import annotations

import enum
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import EntrySource, JournalEntry, User
from ..permissions import Permission, require
from . import accounts as acct
from . import worker_debts
from .booking import book
from .expense_kinds import ExpenseCategory, account_to_book
from .ledger import LineInput


class OtherIncomeKind(enum.StrEnum):
    YOUTUBE_ADSENSE = "youtube_adsense"
    YOUTUBE_SPONSOR = "youtube_sponsor"
    INTEREST = "interest"


ACCOUNT_BY_OTHER_INCOME = {
    OtherIncomeKind.YOUTUBE_ADSENSE: acct.OTHER_REVENUES,
    OtherIncomeKind.YOUTUBE_SPONSOR: acct.OTHER_REVENUES,
    OtherIncomeKind.INTEREST: acct.INTEREST_INCOME,
}


def record_expense(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    category: ExpenseCategory | str,
    amount_cents: int,
    payment_method: acct.PaymentMethod,
    sales_tax_cents: int = 0,
    partner: str | None = None,
    personal_choice: acct.PersonalPaymentChoice | None = None,
    vendor_id: int | None = None,
    description: str = "",
    post_now: bool = False,
) -> JournalEntry:
    """B6 A: debit the category's account (tax paid to 6391), credit what paid for it. ``category`` is the key of an
    ``ExpenseKind``."""
    require(user, "record expenses", Permission.LOG_OWN)
    if amount_cents <= 0:
        raise BookkeepingError("An expense must be above zero.")
    paid_by = _worker_who_paid(session, payment_method, partner, personal_choice)
    lines = [
        LineInput(
            acct.account_id(session, account_to_book(session, category)),
            debit_cents=amount_cents,
            description=description,
        ),
        LineInput(acct.account_id(session, acct.SALES_TAX_PAID), debit_cents=sales_tax_cents),
        LineInput(
            paid_by.account_id
            if paid_by
            else acct.payment_account_id(session, payment_method, partner, personal_choice),
            credit_cents=amount_cents + sales_tax_cents,
            description=description,
        ),
    ]
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.EXPENSE,
        lines=lines,
        contact_id=vendor_id,
        post_now=post_now,
    )
    if paid_by:
        worker_debts.remember(session, paid_by, entry)
    return entry


def _worker_who_paid(
    session: Session,
    method: acct.PaymentMethod,
    partner: str | None,
    personal_choice: acct.PersonalPaymentChoice | None,
) -> worker_debts.Payee | None:
    """None when the business paid it, or an owner."""
    if method != acct.PaymentMethod.PARTNER_PERSONAL or not (partner or "").startswith(worker_debts.WORKER):
        return None
    if personal_choice != acct.PersonalPaymentChoice.PAY_BACK:
        raise BookkeepingError("A worker is paid back. Only an owner can add to their capital.")
    return worker_debts.payee(session, partner)


@dataclass(frozen=True)
class Trip:
    """One trip from the mileage screen (B6 B). ``rate_cents_per_mile`` is the IRS rate for its date."""

    trip_date: date
    miles: Decimal
    rate_cents_per_mile: Decimal
    parking_cents: int = 0
    tolls_cents: int = 0
    purpose: str = ""

    @property
    def amount_cents(self) -> int:
        mileage = (self.miles * self.rate_cents_per_mile).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
        return int(mileage) + self.parking_cents + self.tolls_cents


def post_monthly_mileage(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: str,
    trips: list[Trip],
    post_now: bool = False,
) -> JournalEntry:
    """B6 B month end: debit 6440 per trip, credit 2220 Due to Member for the driver, or 2000 for a worker (#434)."""
    require(user, "post mileage", Permission.KEEP_BOOKS)
    driver = worker_debts.payee(session, partner)
    if not trips:
        raise BookkeepingError(f"No trips for {driver.name} this month.")
    vehicle_id = acct.account_id(session, acct.VEHICLE_EXPENSE)
    lines = [
        LineInput(vehicle_id, debit_cents=trip.amount_cents, description=f"{trip.trip_date}: {trip.purpose}")
        for trip in trips
    ]
    lines.append(
        LineInput(
            driver.account_id,
            credit_cents=sum(trip.amount_cents for trip in trips),
            description=f"Mileage owed to {driver.name}",
        )
    )
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=f"Mileage {entry_date:%Y-%m} {driver.name}",
        source=EntrySource.MILEAGE,
        lines=lines,
        post_now=post_now,
    )
    worker_debts.remember(session, driver, entry)
    return entry


def record_other_income(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    reference: str,
    kind: OtherIncomeKind,
    amount_cents: int,
    received_by: acct.PaymentMethod = acct.PaymentMethod.BANK,
    post_now: bool = False,
) -> JournalEntry:
    """B6 D: YouTube to 4200 (tagged in the description), interest to 7000."""
    require(user, "record income", Permission.KEEP_BOOKS)
    if amount_cents <= 0:
        raise BookkeepingError("Income must be above zero.")
    if not acct.can_be_paid_into(session, received_by):
        raise BookkeepingError(f"Income can't come in on {acct.payment_name(session, received_by)}.")
    description = kind.value.replace("_", " ")
    lines = [
        LineInput(acct.payment_account_id(session, received_by), debit_cents=amount_cents, description=description),
        LineInput(
            acct.account_id(session, ACCOUNT_BY_OTHER_INCOME[kind]), credit_cents=amount_cents, description=description
        ),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.SALE,
        lines=lines,
        post_now=post_now,
    )
