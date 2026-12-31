"""The Mileage log's legs, kept on the server so every partner sees them (issue 76). Posting a month still goes
through expenses.post_monthly_mileage, unchanged; it only marks the legs it paid, so none is paid twice."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import EntrySource, JournalEntry, MileageLeg, User
from ..permissions import Permission, require
from . import worker_debts

MAX_MILES_TENTHS = 10_000 * 10  # a 10,000-mile leg is a typo


@dataclass(frozen=True)
class NewLeg:
    trip_date: date
    driver: str  # an owner's key, or a worker's (services/worker_debts.py)
    category: str
    event: str
    from_place: str
    to_place: str
    miles_tenths: int
    miles_source: str
    parking_cents: int
    tolls_cents: int
    purpose: str
    show_key: str = ""
    # A leg brought over from a browser where its month was already posted: the entry that paid it.
    entry_id: int | None = None


def legs_in_year(session: Session, year: int) -> list[MileageLeg]:
    """Every partner's legs in the year, oldest first."""
    query = select(MileageLeg).where(
        MileageLeg.trip_date >= date(year, 1, 1), MileageLeg.trip_date <= date(year, 12, 31)
    )
    return list(session.scalars(query.order_by(MileageLeg.trip_date, MileageLeg.id)))


def add_leg(session: Session, user: User, new: NewLeg) -> MileageLeg:
    require(user, "log mileage", Permission.LOG_OWN)
    driver = worker_debts.payee(session, new.driver).name
    if not new.from_place.strip() or not new.to_place.strip():
        raise BookkeepingError("Fill in where from and where to.")
    if not 0 < new.miles_tenths <= MAX_MILES_TENTHS:
        raise BookkeepingError("Enter the miles, like 32.4.")
    if new.parking_cents < 0 or new.tolls_cents < 0:
        raise BookkeepingError("Parking and tolls can't be below zero.")
    leg = MileageLeg(
        trip_date=new.trip_date,
        driver=new.driver,
        category=new.category.strip(),
        event=new.event.strip(),
        from_place=new.from_place.strip(),
        to_place=new.to_place.strip(),
        miles_tenths=new.miles_tenths,
        miles_source=new.miles_source.strip(),
        parking_cents=new.parking_cents,
        tolls_cents=new.tolls_cents,
        purpose=new.purpose.strip(),
        show_key=new.show_key.strip(),
        entry_id=_paid_by(session, new),
        created_by_id=user.id,
    )
    session.add(leg)
    session.flush()
    audit.log(session, user, "mileage.leg_add", "mileage_leg", leg.id, _words(leg, driver))
    return leg


def _paid_by(session: Session, new: NewLeg) -> int | None:
    """A leg logged in a browser before the log was on the server (#76) may already be paid: it keeps that entry, so
    it is never paid twice. Only a mileage entry for the same driver counts."""
    if new.entry_id is None:
        return None
    entry = session.get(JournalEntry, new.entry_id)
    if entry is None or entry.source != EntrySource.MILEAGE or new.driver not in entry.reference.split():
        raise BookkeepingError(f"Entry {new.entry_id} isn't {new.driver}'s mileage, so the leg can't be marked paid.")
    return entry.id


def delete_leg(session: Session, user: User, leg_id: int) -> None:
    require(user, "delete mileage", Permission.LOG_OWN)
    leg = session.get(MileageLeg, leg_id)
    if leg is None:
        raise NotFound("This drive isn't in the mileage log any more. Nothing was changed. Load this page again.")
    if leg.created_by_id != user.id:
        require(user, "delete someone else's mileage", Permission.KEEP_BOOKS)
    if _is_paid(session, leg):
        raise BookkeepingError("That drive is already posted, so it can't be deleted. Reverse the month's entry first.")
    driver = worker_debts.names(session).get(leg.driver, leg.driver)
    audit.log(session, user, "mileage.leg_delete", "mileage_leg", leg.id, _words(leg, driver))
    session.delete(leg)


def legs_to_post(session: Session, leg_ids: list[int], partner: str) -> list[MileageLeg]:
    """The legs a month's posting pays for, checked before anything is booked: all found, all this driver's, none
    already paid."""
    legs = list(session.scalars(select(MileageLeg).where(MileageLeg.id.in_(leg_ids))))
    missing = sorted(set(leg_ids) - {leg.id for leg in legs})
    if missing:
        raise NotFound(
            "Some of these drives aren't in the mileage log any more. Nothing was changed. Load this page again."
        )
    others = [leg for leg in legs if leg.driver != partner]
    if others:
        names = worker_debts.names(session)
        raise BookkeepingError(
            f"Leg {others[0].id} was driven by {names[others[0].driver]}, not {names.get(partner, partner)}."
        )
    paid = [leg for leg in legs if _is_paid(session, leg)]
    if paid:
        raise BookkeepingError(f"Leg {paid[0].id} on {paid[0].trip_date} is already posted. Nothing was posted.")
    return legs


def mark_paid(legs: list[MileageLeg], entry: JournalEntry) -> None:
    for leg in legs:
        leg.entry_id = entry.id


def _is_paid(session: Session, leg: MileageLeg) -> bool:
    """Paid while its entry stands. An entry that was reversed frees its legs to be posted again."""
    if leg.entry_id is None:
        return False
    entry = session.get(JournalEntry, leg.entry_id)
    return entry is not None and entry.reversed_by_entry_id is None


def is_paid(session: Session, leg: MileageLeg) -> bool:
    return _is_paid(session, leg)


def _words(leg: MileageLeg, driver: str) -> str:
    return f"{leg.trip_date} {driver}: {leg.from_place} to {leg.to_place}, {leg.miles_tenths / 10:.1f} mi"
