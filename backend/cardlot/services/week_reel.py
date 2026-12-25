"""What feeds "This week" on Home, and how to change it (#202, part 4): which areas of History it shows and how many
days back. Shared by the business; the accountant only reads, and each change shows in History."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import User, WeekReelSetting
from ..permissions import Permission, require
from .history import BOOKKEEPING, INVENTORY, LISTINGS, PERFORMANCE, PURCHASES, SALES, SHIPPING, TASKS

AREAS = (BOOKKEEPING, INVENTORY, LISTINGS, PERFORMANCE, PURCHASES, SALES, SHIPPING, TASKS, "Mileage")
DAYS = 7
MOST_DAYS = 31


@dataclass(frozen=True)
class WeekReel:
    areas: list[str]  # empty: every area but System
    days: int


def setting(session: Session) -> WeekReel:
    row = session.scalar(select(WeekReelSetting))
    return WeekReel(list(row.areas), row.days) if row else WeekReel([], DAYS)


def change(session: Session, user: User, areas: list[str], days: int) -> WeekReel:
    require(user, 'change "This week"', Permission.TEAM)
    unknown = [area for area in areas if area not in AREAS]
    if unknown:
        raise BookkeepingError(f"History has no area called {unknown[0]}.")
    if not 1 <= days <= MOST_DAYS:
        raise BookkeepingError(f'"This week" can look back 1 to {MOST_DAYS} days.')
    row = session.scalar(select(WeekReelSetting)) or WeekReelSetting()
    row.areas, row.days = sorted(set(areas)), days
    session.add(row)
    shown = ", ".join(row.areas) or "every area"
    audit.log(session, user, "week_reel.change", "week_reel", 1, f"{shown}, {days} days back")
    session.flush()
    return WeekReel(list(row.areas), row.days)
