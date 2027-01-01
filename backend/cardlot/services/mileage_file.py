"""The mileage log as a file for the accountant (#585): one CSV, the same in the year-end package and on the Mileage
page. It goes by calendar year, as mileage does for taxes, whatever the business year is."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from ..models import MileageLeg
from ..money import fmt
from . import mileage_legs, worker_debts
from .expenses import Trip
from .report_files import Table

# The IRS business rate in cents a mile, by the first day it applies (IR-2025-128, IR-2026-29, IR-2026-155). The
# Mileage page has the same list (RATES in mileageLogic.ts); a test fails when the two differ, so file and page agree to
# the cent.
RATES: tuple[tuple[date, Decimal], ...] = (
    (date(2025, 1, 1), Decimal("70")),
    (date(2026, 1, 1), Decimal("72.5")),
    (date(2026, 7, 1), Decimal("76")),
    (date(2027, 1, 1), Decimal("76.5")),
)


def rate_for(day: date) -> Decimal:
    """A day before the first rate gets the first one, as on the Mileage page."""
    return next((rate for first_day, rate in reversed(RATES) if day >= first_day), RATES[0][1])


def log_table(session: Session, year: int) -> Table:
    """Every drive of the calendar year, then each driver's totals."""
    legs = mileage_legs.legs_in_year(session, year)
    names = worker_debts.names(session)
    table = [[f"Mileage log, Jan 1 to Dec 31, {year}"]]
    table.append(
        ["Date", "Driver", "Category", "Event", "From", "To", "Miles", "Miles from", "Purpose"]
        + ["Rate (cents a mile)", "Mileage", "Parking", "Tolls", "Total"]
    )
    table += [_drive_row(leg, names[leg.driver]) for leg in legs]
    table += [[], ["Totals", "Drives", "Miles", "Mileage", "Parking", "Tolls", "Total"]]
    for driver in sorted({leg.driver for leg in legs}):
        table.append(_total_row(names[driver], [leg for leg in legs if leg.driver == driver]))
    table.append(_total_row("All drivers", legs))
    return table


def _mileage_cents(leg: MileageLeg) -> int:
    """Without parking and tolls. Rounded drive by drive, as the page and the month's posting do."""
    return Trip(leg.trip_date, _miles(leg.miles_tenths), rate_for(leg.trip_date)).amount_cents


def _miles(tenths: int) -> Decimal:
    return Decimal(tenths) / 10


def _drive_row(leg: MileageLeg, driver: str) -> list[str]:
    mileage = _mileage_cents(leg)
    return [
        leg.trip_date.isoformat(),
        driver,
        leg.category,
        leg.event,
        leg.from_place,
        leg.to_place,
        f"{_miles(leg.miles_tenths):.1f}",
        leg.miles_source,
        leg.purpose,
        str(rate_for(leg.trip_date)),
        fmt(mileage),
        fmt(leg.parking_cents),
        fmt(leg.tolls_cents),
        fmt(mileage + leg.parking_cents + leg.tolls_cents),
    ]


def _total_row(name: str, legs: Sequence[MileageLeg]) -> list[str]:
    mileage = sum(_mileage_cents(leg) for leg in legs)
    parking = sum(leg.parking_cents for leg in legs)
    tolls = sum(leg.tolls_cents for leg in legs)
    return [
        name,
        str(len(legs)),
        f"{_miles(sum(leg.miles_tenths for leg in legs)):.1f}",
        fmt(mileage),
        fmt(parking),
        fmt(tolls),
        fmt(mileage + parking + tolls),
    ]
