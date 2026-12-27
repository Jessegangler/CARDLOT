"""Closing a business's account (#587): Settings › Backups › "Close the account", on a server with a front desk.

The business cuts its own connections and writes down the day (services/account_closing.py). Until that day the desk
passes on only what reads. Then it deletes the business, and here everything that says whose it was. What stays is the
number, and when it was closed and deleted. The desk's own backups have the logins until they age out.
"""

from __future__ import annotations

import logging
import threading
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel
from sqlalchemy import and_, delete, or_, select, text, update
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..db import session_scope
from ..deps import CurrentUser, DbSession, SessionToken
from ..errors import BookkeepingError, NotFound
from ..models import AuditLog, AuthToken, KnownDevice, PasswordLink, RecoveryCode, SecondStep, SignInTry, User
from ..routes.auth import ask_password
from . import accounts
from .businesses import Business, Businesses, Server
from .keep_backed_up import KEPT
from .sign_in import same_person

LOOK_EVERY_SECONDS = 3600
READS = {"GET", "HEAD"}
# These change nothing in the books, and someone who leaves needs them.
STILL_WORKS = {"/api/download-everything", "/api/papers/agreements", "/api/support"}
CLOSED, KEPT_OPEN, DELETED = "business.close", "business.keep", "business.delete"
AN_OWNER = "an owner"
CLOSED_SUBJECT = "Your CARDLOT account closes on {day}"
CLOSED_MAIL = """{who} closed the account of {business} at CARDLOT.

Until {day} you can still sign in, look at everything and download it. On that day all of it is deleted. Until then an
owner can keep the account, under Settings, Backups:
{address}
"""
KEPT_SUBJECT = "Your CARDLOT account stays"
KEPT_MAIL = """{who} kept the account of {business} at CARDLOT, so nothing is deleted. Connect eBay and the bank again
under Settings, Connections:
{address}
"""

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/businesses/closing", dependencies=[Depends(same_person)])


class ClosingOut(BaseModel):
    """``delete_on`` is empty while the account is open. ``backups_gone_on``: when the last copy of the logins goes."""

    delete_on: date | None
    backups_gone_on: date | None


class CloseIn(BaseModel):
    current_password: str


def why_not(business: Business, method: str, path: str) -> str | None:
    """Why the desk doesn't pass this on to a business whose account closes."""
    if business.delete_on is None or method in READS or path in STILL_WORKS:
        return None
    return (
        f"This account closes on {_in_words(business.delete_on)}, so nothing can be changed. "
        "An owner can keep it under Settings › Backups."
    )


@router.get("")
def closing(request: Request, session: DbSession, person: CurrentUser, token: SessionToken) -> ClosingOut:
    return _closing_out(_picked(request, session, person, token)[0].delete_on)


@router.post("")
def close_account(
    body: CloseIn,
    request: Request,
    session: DbSession,
    person: CurrentUser,
    token: SessionToken,
    afterwards: BackgroundTasks,
) -> ClosingOut:
    business, desk_key = _picked(request, session, person, token)
    ask_password(request, session, person, body.current_password)
    if business.delete_on is not None:  # closing it twice doesn't move the day
        return _closing_out(business.delete_on)
    said = request.app.state.server.ask(business.number, "close-account", {"desk_key": desk_key})
    delete_on = date.fromisoformat(said["delete_on"])
    request.app.state.businesses.close_account(business.number, delete_on)
    audit.log(session, person, CLOSED, "business", business.number, f"to be deleted on {delete_on.isoformat()}")
    session.commit()
    day = _in_words(delete_on)
    mail = CLOSED_MAIL.format(who=_name(person), business=business.name, day=day, address=request.app.state.address)
    _tell(request, afterwards, said["owners"], CLOSED_SUBJECT.format(day=day), mail)
    return _closing_out(delete_on)


@router.delete("")
def keep_account(
    request: Request, session: DbSession, person: CurrentUser, token: SessionToken, afterwards: BackgroundTasks
) -> ClosingOut:
    business, desk_key = _picked(request, session, person, token)
    if business.delete_on is not None:
        said = request.app.state.server.ask(business.number, "keep-account", {"desk_key": desk_key})
        request.app.state.businesses.keep_account(business.number)
        audit.log(session, person, KEPT_OPEN, "business", business.number)
        session.commit()
        mail = KEPT_MAIL.format(who=_name(person), business=business.name, address=request.app.state.address)
        _tell(request, afterwards, said["owners"], KEPT_SUBJECT, mail)
    return _closing_out(None)


def _picked(request: Request, session: Session, person: User, token: str) -> tuple[Business, str]:
    """The business they are in, and what it knows them by."""
    picked = accounts.picked(session, token)
    businesses: Businesses = request.app.state.businesses
    business = next((each for each in businesses.open_ones() if picked and each.number == picked.business_number), None)
    membership = session.get(accounts.Membership, (person.id, business.number)) if business else None
    if business is None or membership is None:
        raise NotFound("Pick a business first.")
    return business, membership.desk_key


def _closing_out(delete_on: date | None) -> ClosingOut:
    return ClosingOut(delete_on=delete_on, backups_gone_on=delete_on and delete_on + timedelta(days=KEPT))


def _in_words(day: date) -> str:
    return f"{day:%B} {day.day}, {day.year}"


def _name(person: User) -> str:
    return person.display_name or person.username


def _tell(request: Request, afterwards: BackgroundTasks, owners: list[str], subject: str, mail: str) -> None:
    """Every owner hears of it, in case it wasn't them. Only once email is set up."""
    mailer = request.app.state.mailer
    if mailer is not None:
        for owner in owners:
            afterwards.add_task(mailer.send_or_log, owner, subject, mail)


# Once the day has come


def delete_what_is_closed(businesses: Businesses, server: Server, session_factory: sessionmaker[Session]) -> None:
    for business in businesses.to_delete(datetime.now(UTC).date()):
        try:
            businesses.delete_closed(server, business.number)
        except BookkeepingError as problem:
            logger.error("Business %s, whose account is closed, could not be deleted: %s", business.number, problem)
            continue
        with session_scope(session_factory) as session:
            _forget(session, business.number)
        # Without this, what was deleted can still be found in the unused parts of the file.
        with session_factory.kw["bind"].connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
            connection.execute(text("VACUUM"))
        logger.info("Business %s was deleted: its account was closed.", business.number)


def _forget(session: Session, number: int) -> None:
    """Everything here that says whose business it was. Who works at another one too keeps their login."""
    at_it = select(User).join(accounts.Membership).where(accounts.Membership.business_number == number)
    people = session.scalars(at_it).all()
    for table in (accounts.Membership, accounts.PickedBusiness, accounts.LoginLink):
        session.execute(delete(table).where(table.business_number == number))
    for person in people:
        works_here = accounts.is_operator(session, person) or accounts.is_helper(session, person)
        if not accounts.memberships(session, person) and not works_here:
            _forget_login(session, person)
    # The email addresses and usernames in what was logged about it. That it was closed, and when, stays.
    about_it = and_(AuditLog.object_type == "business", AuditLog.object_id == str(number))
    session.execute(delete(AuditLog).where(about_it, AuditLog.action.not_in((CLOSED, KEPT_OPEN))))
    session.execute(update(AuditLog).where(about_it).values(user_id=None, username=AN_OWNER))
    audit.log(session, None, DELETED, "business", number)


def _forget_login(session: Session, person: User) -> None:
    for table in (AuthToken, KnownDevice, PasswordLink, SecondStep, RecoveryCode, accounts.NewEmail):
        session.execute(delete(table).where(table.user_id == person.id))
    session.execute(delete(SignInTry).where(SignInTry.username == person.username))
    session.execute(update(AuditLog).where(AuditLog.user_id == person.id).values(user_id=None, username=AN_OWNER))
    about_them = and_(AuditLog.object_type == "user", AuditLog.object_id == str(person.id))
    session.execute(delete(AuditLog).where(or_(about_them, AuditLog.detail.contains(person.username))))
    session.delete(person)
    session.flush()


def keep_deleting(
    businesses: Businesses, server: Server, session_factory: sessionmaker[Session], stop: threading.Event
) -> None:
    while not stop.wait(LOOK_EVERY_SECONDS):
        try:
            delete_what_is_closed(businesses, server, session_factory)
        except Exception:  # the next look tries again
            logger.exception("Looking for closed accounts failed.")
