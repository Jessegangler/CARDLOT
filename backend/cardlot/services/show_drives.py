"""The drive to a card show (#237): the legs in the Mileage log that belong to a show, and saving them from its page."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import CardShow, MileageLeg, User
from .mileage_legs import NewLeg, add_leg


def key_of(show: CardShow) -> str:
    return f"card_show:{show.id}"


def legs_of(session: Session, show: CardShow) -> list[MileageLeg]:
    """Oldest first. A leg logged by hand counts too, when it is on the show's date and names the show or its place."""
    found = session.scalars(
        select(MileageLeg)
        .where(or_(MileageLeg.show_key == key_of(show), MileageLeg.trip_date == show.show_date))
        .order_by(MileageLeg.trip_date, MileageLeg.id)
    )
    names = {_plain(show.name), _plain(show.place)} - {""}
    return [
        leg
        for leg in found
        if leg.show_key == key_of(show)
        or (not leg.show_key and names & {_plain(leg.event), _plain(leg.from_place), _plain(leg.to_place)})
    ]


def log(session: Session, user: User, show: CardShow, drives: list[NewLeg]) -> None:
    """All of them or none. One that is logged for this show already is skipped, so saving twice does nothing."""
    if show.closed_at is None:
        raise BookkeepingError("Finish the event first.")
    known = {_drive(leg) for leg in legs_of(session, show)}
    for new in drives:
        if _drive(new) not in known:
            known.add(_drive(new))
            add_leg(session, user, new)


def _drive(leg: MileageLeg | NewLeg) -> tuple:
    return leg.trip_date, leg.driver, _plain(leg.from_place), _plain(leg.to_place)


def _plain(words: str) -> str:
    """Names compare without regard to capitals or extra spaces."""
    return " ".join(words.split()).lower()
