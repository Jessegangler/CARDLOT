"""The business this CARDLOT belongs to (#428): what reports, invoices and screens call it."""

from __future__ import annotations

import re
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError
from ..models import BusinessProfile, Card, User, utcnow
from .ledger import require_approver

FIELDS = ("legal_name", "display_name", "address", "phone", "email", "time_zone", "serial_prefix")
# Shown until the owner has typed a name.
NO_NAME = "Your business"
ROW_ID = 1
DEFAULT_SERIAL_PREFIX = "CL"
SERIAL_PREFIX_PATTERN = re.compile(r"[A-Z]{1,5}")


def profile(session: Session) -> BusinessProfile:
    """The saved details, or an empty set that is not saved."""
    return session.get(BusinessProfile, ROW_ID) or BusinessProfile(id=ROW_ID, logo_name="", **dict.fromkeys(FIELDS, ""))


def report_name(session: Session) -> str:
    return profile(session).legal_name or NO_NAME


def clock(session: Session) -> int:
    """The business's time zone, as ``us_time`` takes it. Eastern until one is picked."""
    return us_time.ZONES.get(profile(session).time_zone, us_time.EASTERN)


def today(session: Session, now: datetime | None = None) -> date:
    """The day on the business's own clock."""
    return us_time.local(clock(session), now or utcnow()).date()


def serial_prefix(session: Session) -> str:
    """What every card number starts with, dash included: "CL-"."""
    return f"{profile(session).serial_prefix or DEFAULT_SERIAL_PREFIX}-"


def save(session: Session, user: User | None, details: dict[str, str]) -> BusinessProfile:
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
    changed = [key.replace("_", " ") for key in FIELDS if getattr(row, key) != cleaned[key]]
    for key, value in cleaned.items():
        setattr(row, key, value)
    session.add(row)
    session.flush()
    if changed:
        audit.log(session, user, "business.save", "business", ROW_ID, ", ".join(changed))
    return row
