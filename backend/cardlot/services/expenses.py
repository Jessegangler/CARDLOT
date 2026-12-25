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
from . import owner_accounts
from .booking import book
from .ledger import LineInput


class ExpenseCategory(enum.StrEnum):
    SHIPPING_SUPPLIES = "shipping_supplies"
    POSTAGE_AND_LABELS = "postage_and_labels"
    EQUIPMENT_AND_STORAGE = "equipment_and_storage"
    COMPUTERS = "computers"
    SOFTWARE_AND_SUBSCRIPTIONS = "software_and_subscriptions"
    MEALS = "meals"
    TAX_PREPARER = "tax_preparer"
    STARTUP = "startup"
    MERCHANT_FEES = "merchant_fees"
    PAYPAL_FEES = "paypal_fees"
    BOOTH_AND_TABLE_FEES = "booth_and_table_fees"
    MILEAGE_PARKING_TOLLS = "mileage_parking_tolls"
    BANK_FEES = "bank_fees"
    CHARITY = "charity"
    UNKNOWN = "unknown"


# B6 A: category -> account. Unknown goes to 9000 Clearing for Jesse (B0: stop, don't guess).
ACCOUNT_BY_CATEGORY: dict[ExpenseCategory, str] = {
    ExpenseCategory.SHIPPING_SUPPLIES: "6351",
    ExpenseCategory.POSTAGE_AND_LABELS: acct.SHIPPING_AND_POSTAGE,
    ExpenseCategory.EQUIPMENT_AND_STORAGE: acct.EQUIPMENT_AND_TOOLS,
    ExpenseCategory.COMPUTERS: "1510",
    ExpenseCategory.SOFTWARE_AND_SUBSCRIPTIONS: "6110",
    ExpenseCategory.MEALS: "6230",
    ExpenseCategory.TAX_PREPARER: "6290",
    ExpenseCategory.STARTUP: "6005",
    ExpenseCategory.MERCHANT_FEES: acct.MERCHANT_FEES,
    ExpenseCategory.PAYPAL_FEES: acct.PAYPAL_FEES,
    ExpenseCategory.BOOTH_AND_TABLE_FEES: "6160",
    ExpenseCategory.MILEAGE_PARKING_TOLLS: acct.VEHICLE_EXPENSE,
    ExpenseCategory.BANK_FEES: "6030",
    ExpenseCategory.CHARITY: acct.CHARITABLE_CONTRIBUTIONS,
    ExpenseCategory.UNKNOWN: acct.CLEARING,
}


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
    category: ExpenseCategory,
    amount_cents: int,
    payment_method: acct.PaymentMethod,
    sales_tax_cents: int = 0,
    partner: str | None = None,
    personal_choice: acct.PersonalPaymentChoice | None = None,
    vendor_id: int | None = None,
    description: str = "",
    post_now: bool = False,
) -> JournalEntry:
    """B6 A: debit the category's account (tax paid to 6391), credit what paid for it."""
    require(user, "record expenses", Permission.LOG_OWN)
    if amount_cents <= 0:
        raise BookkeepingError("An expense must be above zero.")
    lines = [
        LineInput(
            acct.account_id(session, ACCOUNT_BY_CATEGORY[category]), debit_cents=amount_cents, description=description
        ),
        LineInput(acct.account_id(session, acct.SALES_TAX_PAID), debit_cents=sales_tax_cents),
        LineInput(
            acct.payment_account_id(session, payment_method, partner, personal_choice),
            credit_cents=amount_cents + sales_tax_cents,
            description=description,
        ),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.EXPENSE,
        lines=lines,
        contact_id=vendor_id,
        post_now=post_now,
    )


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
    """B6 B month end: debit 6440 per trip, credit 2220 Due to Member for the driver."""
    require(user, "post mileage", Permission.KEEP_BOOKS)
    if not trips:
        raise BookkeepingError(f"No trips for {partner} this month.")
    owner_accounts.owner_by_key(session, partner)
    vehicle_id = acct.account_id(session, acct.VEHICLE_EXPENSE)
    lines = [
        LineInput(vehicle_id, debit_cents=trip.amount_cents, description=f"{trip.trip_date}: {trip.purpose}")
        for trip in trips
    ]
    lines.append(
        LineInput(
            acct.account_id(session, acct.DUE_TO_MEMBER),
            credit_cents=sum(trip.amount_cents for trip in trips),
            description=f"Mileage owed to {partner}",
        )
    )
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=f"Mileage {entry_date:%Y-%m} {partner}",
        source=EntrySource.MILEAGE,
        lines=lines,
        post_now=post_now,
    )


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
