"""Cards that have sat unsold too long, counted from the day we got them (#264). Sabo only points them out.

A sport with a season: a card has sat too long once we've had it through one full season of its sport (we had it on
the day the season started) and the next season is halfway through. Other sports, and cards with no sport: after a
number of days, 365 at first. Hold and Listed cards only, with a purchase date; cards at the grader or in the
low-value pile are left out. Cards bought together (same purchase date and lot) are one purchase, so one alert.
"""

from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass
from datetime import date

from sqlalchemy import Row, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Card, CardKind, CardStatus, SportSeason, User
from ..permissions import Permission, require
from .low_value_cards import BINDER_LOT

NO_SEASON_DAYS = 365
CHEAP_CENTS = 2000
# Each league's usual regular season, (start month, day, end month, day). A person can change them; exact dates for
# each year aren't needed.
USUAL_SEASONS: dict[str, tuple[int, int, int, int]] = {
    "Baseball": (3, 27, 9, 28),
    "Basketball": (10, 21, 4, 12),
    "Football": (9, 4, 1, 4),
    "Hockey": (10, 7, 4, 16),
    "Soccer": (2, 21, 10, 18),
}


def _day_in(year: int, month: int, day: int) -> date:
    """February 29 can be picked, and is the 28th in most years."""
    return date(year, month, min(day, monthrange(year, month)[1]))


@dataclass(frozen=True)
class Season:
    start_month: int
    start_day: int
    end_month: int
    end_day: int

    def starting_in(self, year: int) -> tuple[date, date]:
        start = _day_in(year, self.start_month, self.start_day)
        over_new_year = (self.end_month, self.end_day) < (self.start_month, self.start_day)
        end = _day_in(year + over_new_year, self.end_month, self.end_day)
        return start, end

    def first_start_from(self, day: date) -> int:
        """The year of the first season that starts on or after ``day``."""
        return day.year if self.starting_in(day.year)[0] >= day else day.year + 1


@dataclass(frozen=True)
class Age:
    days: int
    full_seasons: int | None  # None for a sport without a season
    too_long: bool

    def words(self) -> str:
        seasons = (
            ""
            if self.full_seasons is None
            else f", through {self.full_seasons} full season" + ("" if self.full_seasons == 1 else "s")
        )
        return f"Owned {self.days:,} days{seasons}"


def seasons(session: Session) -> dict[str, Season]:
    """The saved seasons, or the usual ones for a sport nobody changed."""
    saved = {
        row.sport: Season(row.start_month, row.start_day, row.end_month, row.end_day)
        for row in session.scalars(select(SportSeason))
    }
    return {**{sport: Season(*days) for sport, days in USUAL_SEASONS.items()}, **saved}


def age(purchase_date: date, sport: str, today: date, by_sport: dict[str, Season], no_season_days: int) -> Age:
    days = (today - purchase_date).days
    season = by_sport.get(sport)
    if season is None:
        return Age(days, None, days >= no_season_days)
    first = season.first_start_from(purchase_date)
    full = 0
    year = first
    while True:
        start, end = season.starting_in(year)
        if end > today:
            break
        full += 1
        year += 1
    start, end = season.starting_in(first + 1)
    halfway = start + (end - start) / 2
    return Age(days, full, today >= halfway)


@dataclass(frozen=True)
class Purchase:
    """Cards bought together that have sat too long."""

    purchase_date: date
    lot: str
    card_ids: list[int]
    cards: int  # counting each card in a group
    cheap: bool  # every card under the cheap line: only in the weekly summary


def _price(card: Row) -> int:
    return (
        card.listed_price_cents if card.listed_price_cents is not None else card.cost_cents // max(card.group_count, 1)
    )


def _season_of(card: Row) -> str:
    """The sport whose season counts. Only a sports card has one: a sealed box doesn't go out of season (#436)."""
    return card.sport if card.kind == CardKind.SPORTS else ""


def sat_too_long(
    session: Session, today: date, no_season_days: int = NO_SEASON_DAYS, cheap_cents: int = CHEAP_CENTS
) -> list[Purchase]:
    """Each purchase with cards that have sat too long, oldest first."""
    return [purchase for purchase, _rows in with_their_cards(session, today, no_season_days, cheap_cents, by_cost=True)]


def with_their_cards(
    session: Session,
    today: date,
    no_season_days: int = NO_SEASON_DAYS,
    cheap_cents: int = CHEAP_CENTS,
    *,
    by_cost: bool,
) -> list[tuple[Purchase, list[CardRow]]]:
    """``sat_too_long``, each purchase with its cards by serial. Without ``by_cost`` no price says what a card cost."""
    by_sport = seasons(session)
    cards = session.execute(
        select(
            Card.id,
            Card.serial,
            Card.description,
            Card.status,
            Card.kind,
            Card.sport,
            Card.lot,
            Card.purchase_date,
            Card.group_count,
            Card.cost_cents,
            Card.listed_price_cents,
            Card.times_shown,
        )
        .where(
            Card.status.in_((CardStatus.HOLD, CardStatus.LISTED)),
            Card.purchase_date.is_not(None),
            Card.lot != BINDER_LOT,  # the low-value pile
        )
        .order_by(Card.serial)
    )
    ages: dict[tuple[date, str], Age] = {}  # the same for every card of a sport bought that day
    groups: dict[tuple[date, str], list[Row]] = {}
    for card in cards:
        alike = card.purchase_date, _season_of(card)
        if alike not in ages:
            ages[alike] = age(*alike, today, by_sport, no_season_days)
        if ages[alike].too_long:
            groups.setdefault((card.purchase_date, card.lot), []).append(card)
    return [
        (
            Purchase(
                purchase_date=bought,
                lot=lot,
                card_ids=sorted(card.id for card in found),
                cards=sum(card.group_count for card in found),
                cheap=all(_price(card) < cheap_cents for card in found),
            ),
            [_card_row(card, ages[card.purchase_date, _season_of(card)], by_cost) for card in found],
        )
        for (bought, lot), found in sorted(groups.items())
    ]


def set_season(session: Session, user: User, sport: str, start: tuple[int, int], end: tuple[int, int]) -> None:
    require(user, "change sports seasons", Permission.GOALS)
    for month, day in (start, end):
        try:
            date(2024, month, day)  # a leap year, so February 29 is allowed
        except ValueError as problem:
            raise BookkeepingError(f"{month}/{day} isn't a day of the year.") from problem
    row = session.get(SportSeason, sport) or SportSeason(sport=sport)
    row.start_month, row.start_day, row.end_month, row.end_day = (*start, *end)
    session.add(row)
    audit.log(session, user, "sabo.season", "sport", sport, f"{sport}: {start[0]}/{start[1]} to {end[0]}/{end[1]}")
    session.flush()


@dataclass(frozen=True)
class CardRow:
    """One card of a purchase that sat too long, as the opened list shows it, with one short suggestion."""

    id: int
    serial: str
    description: str
    status: str
    price_cents: int | None  # without an asking price its cost, or null for someone who may not see that
    owned: str  # "Owned 480 days, through 1 full season"
    suggestion: str


def suggestion(card: Row) -> str:
    """Sabo only suggests; it never changes a price, a status or a show."""
    if card.times_shown >= 2:
        return "Try a card show"
    if card.status == CardStatus.LISTED:
        return "Try a lower price"
    return "List it, or take it to a show"


def _card_row(card: Row, owned: Age, by_cost: bool) -> CardRow:
    price_cents = _price(card) if by_cost else card.listed_price_cents
    return CardRow(
        card.id, card.serial, card.description, card.status.value, price_cents, owned.words(), suggestion(card)
    )
