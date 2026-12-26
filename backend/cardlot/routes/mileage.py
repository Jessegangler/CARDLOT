"""The Mileage log's legs: /api/mileage/legs (issue 76)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import MileageLeg
from ..permissions import Permission, require
from ..services import accounts as acct
from ..services import business, card_shows, mileage_file, mileage_legs, show_drives
from ..services.report_files import csv_text

router = APIRouter(prefix="/api/mileage", tags=["mileage"])


class LegIn(BaseModel):
    trip_date: date
    driver: acct.Partner
    category: str = Field(default="", max_length=60)
    event: str = Field(default="", max_length=120)
    from_place: str = Field(max_length=160)
    to_place: str = Field(max_length=160)
    miles: Decimal = Field(gt=0, max_digits=6, decimal_places=1)
    miles_source: str = Field(default="", max_length=120)
    parking_cents: int = Field(default=0, ge=0)
    tolls_cents: int = Field(default=0, ge=0)
    purpose: str = Field(default="", max_length=255)
    show_key: str = Field(default="", max_length=60)
    # Only when bringing a leg over from a browser whose month was already posted (#76): the entry that paid it.
    entry_id: int | None = None

    def to_service(self) -> mileage_legs.NewLeg:
        return mileage_legs.NewLeg(**self.model_dump(exclude={"miles"}), miles_tenths=int(self.miles * 10))


class LegOut(BaseModel):
    """``miles`` with one decimal. ``entry_id`` is set once its month is posted."""

    id: int
    trip_date: date
    driver: str
    category: str
    event: str
    from_place: str
    to_place: str
    miles: Decimal
    miles_source: str
    parking_cents: int
    tolls_cents: int
    purpose: str
    show_key: str
    entry_id: int | None
    created_at: datetime

    @classmethod
    def of(cls, leg: MileageLeg, paid: bool) -> LegOut:
        return cls(
            id=leg.id,
            trip_date=leg.trip_date,
            driver=leg.driver,
            category=leg.category,
            event=leg.event,
            from_place=leg.from_place,
            to_place=leg.to_place,
            miles=Decimal(leg.miles_tenths) / 10,
            miles_source=leg.miles_source,
            parking_cents=leg.parking_cents,
            tolls_cents=leg.tolls_cents,
            purpose=leg.purpose,
            show_key=leg.show_key,
            entry_id=leg.entry_id if paid else None,
            created_at=leg.created_at,
        )


@router.get("/legs")
def list_legs(
    session: DbSession, _user: CurrentUser, year: Annotated[int | None, Query(ge=2000, le=2100)] = None
) -> list[LegOut]:
    """Every partner's legs in the year (this year when left out): the log is shared."""
    legs = mileage_legs.legs_in_year(session, year or business.today(session).year)
    return [LegOut.of(leg, mileage_legs.is_paid(session, leg)) for leg in legs]


@router.get("/legs/file", response_class=Response)
def legs_file(session: DbSession, user: CurrentUser, year: Annotated[int, Query(ge=2000, le=2100)]) -> Response:
    """The calendar year's log as the year-end package has it (#585)."""
    require(user, "see the mileage log", Permission.SEE_MILEAGE)
    return Response(
        content=csv_text(mileage_file.log_table(session, year)),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="mileage-log-{year}.csv"'},
    )


@router.post("/legs", status_code=201)
def add_leg(body: LegIn, session: DbSession, user: CurrentUser) -> LegOut:
    leg = mileage_legs.add_leg(session, user, body.to_service())
    show_drives.remind(session)
    session.commit()
    return LegOut.of(leg, mileage_legs.is_paid(session, leg))


class ShowWithoutDriveOut(BaseModel):
    id: int
    name: str
    show_date: date
    place: str


@router.get("/shows-without-drive")
def shows_without_drive(session: DbSession, _user: CurrentUser) -> list[ShowWithoutDriveOut]:
    """What Home and the Mileage log remind everyone of, the oldest first."""
    shows = show_drives.without_drive(session)
    return [ShowWithoutDriveOut.model_validate(show, from_attributes=True) for show in shows]


class NoDriveIn(BaseModel):
    no_drive: bool


@router.put("/shows/{show_id}/no-drive")
def no_drive(show_id: int, body: NoDriveIn, session: DbSession, user: CurrentUser) -> NoDriveIn:
    """There was no drive to log, or with false there was one after all."""
    show_drives.say_no_drive(session, user, card_shows.load_show(session, show_id), body.no_drive)
    session.commit()
    return body


@router.get("/shows/{show_id}/legs")
def show_legs(show_id: int, session: DbSession, _user: CurrentUser) -> list[LegOut]:
    """The drives to and from a card show, also the ones logged by hand."""
    legs = show_drives.legs_of(session, card_shows.load_show(session, show_id))
    return [LegOut.of(leg, mileage_legs.is_paid(session, leg)) for leg in legs]


@router.post("/shows/{show_id}/legs")
def log_drive(
    show_id: int,
    body: Annotated[list[LegIn], Field(min_length=1, max_length=40)],
    session: DbSession,
    user: CurrentUser,
) -> list[LegOut]:
    """Saves the drive to a finished show, there and back: all of it or nothing, and never twice (#237)."""
    show = card_shows.load_show(session, show_id)
    key = {"show_key": show_drives.key_of(show), "entry_id": None}
    show_drives.log(session, user, show, [leg.model_copy(update=key).to_service() for leg in body])
    session.commit()
    return show_legs(show_id, session, user)


@router.delete("/legs/{leg_id}")
def delete_leg(leg_id: int, session: DbSession, user: CurrentUser) -> dict:
    """Only a leg that isn't posted: ``{"deleted": true}``, JSON like the other calls, for the screen's client."""
    mileage_legs.delete_leg(session, user, leg_id)
    show_drives.remind(session)
    session.commit()
    return {"deleted": True}
