"""The business this CARDLOT belongs to (#428): what reports, invoices and screens call it."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError
from ..models import BusinessProfile, Card, EntrySource, JournalEntry, PeriodLock, User, utcnow
from .ledger import require_approver

FIELDS = ("legal_name", "display_name", "address", "phone", "email", "time_zone", "serial_prefix")
# Shown until the owner has typed a name.
NO_NAME = "Your business"
ROW_ID = 1
DEFAULT_SERIAL_PREFIX = "CL"
SERIAL_PREFIX_PATTERN = re.compile(r"[A-Z]{1,5}")
# The reference of the entry that splits a business year's profit starts with this.
PROFIT_SPLIT_REFERENCE = "Profit split "


def profile(session: Session) -> BusinessProfile:
    """The saved details, or an empty set that is not saved."""
    return session.get(BusinessProfile, ROW_ID) or BusinessProfile(
        id=ROW_ID, logo_name="", first_month=1, **dict.fromkeys(FIELDS, "")
    )


def report_name(session: Session) -> str:
    return profile(session).legal_name or NO_NAME


def clock(session: Session) -> int:
    """The business's time zone, as ``us_time`` takes it. Eastern until one is picked."""
    return us_time.ZONES.get(profile(session).time_zone, us_time.EASTERN)


def today(session: Session, now: datetime | None = None) -> date:
    """The day on the business's own clock."""
    return us_time.local(clock(session), now or utcnow()).date()


def first_month(session: Session) -> int:
    """The month the business year starts in. January until another is picked."""
    return profile(session).first_month


def year_of(session: Session, day: date) -> int:
    """The business year ``day`` is in. Year N is the one that starts in calendar year N."""
    return day.year - (day.month < first_month(session))


def year_bounds(session: Session, year: int) -> tuple[date, date]:
    """The first and last day of business year ``year``."""
    month = first_month(session)
    return date(year, month, 1), date(year + 1, month, 1) - timedelta(days=1)


def year_start(session: Session, day: date) -> date:
    """The first day of the business year ``day`` is in."""
    return year_bounds(session, year_of(session, day))[0]


def first_month_fixed_because(session: Session) -> str:
    """Why the first month can't change any more, or "". Closed books and profit splits are cut by it."""
    if session.scalar(select(PeriodLock).limit(1)) is not None:
        return "A month is locked, so the first month of the business year can't change."
    split = select(JournalEntry.id).where(
        JournalEntry.source == EntrySource.PARTNER,
        JournalEntry.reference.startswith(PROFIT_SPLIT_REFERENCE),
        JournalEntry.reversed_by_entry_id.is_(None),
    )
    if session.scalar(split.limit(1)) is not None:
        return "A year's profit is split, so the first month of the business year can't change."
    return ""


def serial_prefix(session: Session) -> str:
    """What every card number starts with, dash included: "CL-"."""
    return f"{profile(session).serial_prefix or DEFAULT_SERIAL_PREFIX}-"


def save(session: Session, user: User | None, details: dict[str, str | int]) -> BusinessProfile:
    """``first_month`` 0 or left out keeps the one saved."""
    require_approver(user, "change the business details")
    cleaned = {key: " ".join(details.get(key, "").split()) for key in FIELDS}
    if not cleaned["legal_name"]:
        raise BookkeepingError("The legal name can't be empty: reports print it.")
    cleaned["display_name"] = cleaned["display_name"] or cleaned["legal_name"]
    if cleaned["time_zone"] and cleaned["time_zone"] not in us_time.ZONES:
        raise BookkeepingError("Pick a time zone from the list.")
    row = profile(session)
    prefix = cleaned["serial_prefix"].upper() or DEFAULT_SERIAL_PREFIX
    if not SERIAL_PREFIX_PATTERN.fullmatch(prefix):
        raise BookkeepingError("Card numbers can start with 1 to 5 letters.")
    was = row.serial_prefix or DEFAULT_SERIAL_PREFIX
    if prefix != was and session.scalar(select(Card.id).limit(1)) is not None:
        raise BookkeepingError(f"Cards are already numbered {was}-, so this can't change.")
    cleaned["serial_prefix"] = prefix if prefix != DEFAULT_SERIAL_PREFIX else ""
    month = details.get("first_month") or row.first_month
    if month != row.first_month and (why := first_month_fixed_because(session)):
        raise BookkeepingError(why)
    cleaned["first_month"] = month
    changed = [key.replace("_", " ") for key, value in cleaned.items() if getattr(row, key) != value]
    for key, value in cleaned.items():
        setattr(row, key, value)
    session.add(row)
    session.flush()
    if changed:
        audit.log(session, user, "business.save", "business", ROW_ID, ", ".join(changed))
    return row
