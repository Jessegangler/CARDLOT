"""US clock time without the tz database, which Windows' Python doesn't have (``zoneinfo`` fails there without the
``tzdata`` package). US daylight time: from the second Sunday of March at 2 AM to the first Sunday of November at 2 AM,
local time, since 2007."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta, timezone


class NoDaylight(int):
    """A zone that keeps its standard time all year."""


EASTERN = -5  # hours from UTC in standard time
CENTRAL = -6
MOUNTAIN = -7
PACIFIC = -8
ALASKA = -9
ARIZONA = NoDaylight(-7)
HAWAII = NoDaylight(-10)

# The zones a business can pick (#428), by the name that is saved.
ZONES: dict[str, int] = {
    "eastern": EASTERN,
    "central": CENTRAL,
    "mountain": MOUNTAIN,
    "arizona": ARIZONA,
    "pacific": PACIFIC,
    "alaska": ALASKA,
    "hawaii": HAWAII,
}


def _sunday(year: int, month: int, nth: int) -> date:
    first = date(year, month, 1)
    return first + timedelta(days=(6 - first.weekday()) % 7 + 7 * (nth - 1))


def _is_daylight(local_standard: datetime) -> bool:
    """``local_standard`` is the wall clock in standard time, without a zone."""
    year = local_standard.year
    starts = datetime.combine(_sunday(year, 3, 2), time(2))
    ends = datetime.combine(_sunday(year, 11, 1), time(1))  # 2 AM daylight is 1 AM standard
    return starts <= local_standard < ends


def zone(standard_hours: int, when: datetime) -> timezone:
    """The fixed offset that zone has at the moment ``when`` (any aware datetime)."""
    standard = when.astimezone(UTC).replace(tzinfo=None) + timedelta(hours=standard_hours)
    daylight = not isinstance(standard_hours, NoDaylight) and _is_daylight(standard)
    return timezone(timedelta(hours=standard_hours + (1 if daylight else 0)))


def local(standard_hours: int, when: datetime) -> datetime:
    """``when`` on that zone's wall clock."""
    return when.astimezone(zone(standard_hours, when))


def at(standard_hours: int, day: date, clock: time) -> datetime:
    """That wall-clock time on that day in that zone, as an aware datetime."""
    naive = datetime.combine(day, clock)
    daylight = not isinstance(standard_hours, NoDaylight) and _is_daylight(naive)
    return naive.replace(tzinfo=timezone(timedelta(hours=standard_hours + (1 if daylight else 0))))
