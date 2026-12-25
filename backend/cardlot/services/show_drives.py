"""The drive to a card show (#237): the legs in the Mileage log that belong to a show, saving them from its page, and
the reminder that stays until the drive is logged or someone says there was none."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import CardShow, MileageLeg, User, utcnow
from ..permissions import Permission, require
from . import notifications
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
    remind(session)


def without_drive(session: Session) -> list[CardShow]:
    """The finished shows nobody logged a drive for, the oldest first, without those that had none."""
    finished = select(CardShow).where(CardShow.closed_at.is_not(None), CardShow.no_drive_at.is_(None))
    shows = session.scalars(finished.order_by(CardShow.show_date, CardShow.id))
    return [show for show in shows if not legs_of(session, show)]


def say_no_drive(session: Session, user: User | None, show: CardShow, no_drive: bool) -> None:
    """``no_drive`` False undoes it."""
    require(user, "say there was no drive", Permission.LOG_OWN)
    if show.closed_at is None:
        raise BookkeepingError("Finish the event first.")
    if no_drive == (show.no_drive_at is not None):
        return
    show.no_drive_at = utcnow() if no_drive else None
    audit.log(session, user, "card_show.no_drive" if no_drive else "card_show.drive", "card_show", show.id, show.name)
    session.flush()
    remind(session)


def remind(session: Session) -> None:
    """Keeps one notice under the bell for each show without a drive, and takes away those of the others."""
    session.flush()
    notifications.keep_show_drives(session, [(show.name, show.show_date) for show in without_drive(session)])


def _drive(leg: MileageLeg | NewLeg) -> tuple:
    return leg.trip_date, leg.driver, _plain(leg.from_place), _plain(leg.to_place)


def _plain(words: str) -> str:
    """Names compare without regard to capitals or extra spaces."""
    return " ".join(words.split()).lower()
