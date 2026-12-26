"""Letting CARDLOT support look inside (#445). Only an owner can, for 24 hours at a time, and can stop it sooner.
Support sees the screens and changes nothing (deps.check_permission lets them read only). It needs a front desk, which
knows who is support (front_desk/sign_in.py).

Support is nobody's login: it isn't in the list of people, so nobody can give it a role or a password, and there is
nothing to forget to switch off.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import NotFound, NotSignedIn
from ..models import Role, SupportVisit, User, as_utc
from ..permissions import Permission

LASTS = timedelta(hours=24)
OVER = "This business doesn't let support in now. Ask its owner to do it again."
# They look at a screen together with the owner. Whole lists and tax papers never have to leave for that.
NOT_FOR_SUPPORT = (Permission.EXPORT, Permission.TAX_DOCUMENTS)
# Downloads that whoever sees the books may have, so the permissions above don't stop them. The package holds the whole
# ledger and every file of the year.
DOWNLOADS = {
    "/api/bookkeeping/year-end/{year}/package",
    "/api/bookkeeping/accounts/export",
    "/api/bookkeeping/accounts/pdf",
    "/api/performance/owners/{owner_id}/pdf",
}


def _visit(session: Session) -> SupportVisit | None:
    newest = session.scalar(select(SupportVisit).order_by(SupportVisit.id.desc()).limit(1))
    return newest if newest is not None and as_utc(newest.ends_at) > datetime.now(UTC) else None


def until(session: Session) -> datetime | None:
    """Until when support may look, or None."""
    visit = _visit(session)
    return as_utc(visit.ends_at) if visit is not None else None


def let_in(session: Session, user: User) -> datetime:
    """Again while it still lasts makes it 24 hours from now."""
    ends_at = datetime.now(UTC) + LASTS
    visit = _visit(session)
    if visit is None:
        session.add(SupportVisit(let_in_by_id=user.id, ends_at=ends_at))
    else:
        visit.let_in_by_id, visit.ends_at = user.id, ends_at
    audit.log(session, user, "support.let_in")
    return ends_at


def stop(session: Session, user: User) -> None:
    if until(session) is None:
        return
    now = datetime.now(UTC)
    session.execute(update(SupportVisit).where(SupportVisit.ends_at > now).values(ends_at=now))
    audit.log(session, user, "support.stop")


def enter(session: Session, name: str) -> User:
    """The front desk says who it is, for the business's History."""
    visit = _visit(session)
    if visit is None:
        raise NotFound(OVER)
    audit.log(session, None, "support.came_in", detail=name)
    return _support(visit)


def signed_in(session: Session) -> User:
    visit = _visit(session)
    if visit is None:
        raise NotSignedIn(OVER)
    return _support(visit)


def is_support(user: User) -> bool:
    return user.id < 0


def _support(visit: SupportVisit) -> User:
    """Never saved. The number is no real login's, and another one at each visit: who came in at an earlier visit has to
    come in again, so that History has a line for every visit."""
    return User(
        id=-visit.id,
        username="cardlot-support",
        display_name="CARDLOT support",
        role=Role.ACCOUNTANT,
        permissions_removed=[str(each) for each in NOT_FOR_SUPPORT],
    )
