"""People at a business who sign in at the front desk of its server (#443).

The desk has their email, password and second step. The business has their role and everything they do, and decides at
each request whether they still work there. ``User.desk_key`` ties the two together.
"""

from __future__ import annotations

import sqlite3
from contextlib import closing
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, NotSignedIn
from ..models import Role, User
from . import auth, password_links

NOT_HERE = "You don't work at this business any more. Ask its owner for a new invitation."


def _with_key(session: Session, desk_key: str) -> User | None:
    return session.scalar(select(User).where(User.desk_key == desk_key)) if desk_key else None


def signed_in(session: Session, desk_key: str) -> User:
    user = _with_key(session, desk_key)
    if user is None:
        raise NotSignedIn("Please sign in.")
    if why := auth.why_shut(session, user):
        raise NotSignedIn(why)
    return user


def enter(session: Session, desk_key: str, email: str) -> User:
    """They signed in at the desk and picked this business. Their email comes along, for what this business sends."""
    user = _with_key(session, desk_key)
    # Not a 401: they are signed in, only not welcome here.
    if user is None:
        raise NotFound(NOT_HERE)
    if why := auth.why_shut(session, user):
        raise NotFound(why)
    _take_email(session, user, email)
    audit.log(session, user, "user.sign_in", "user", user.id)
    return user


def let_in(session: Session, username: str, desk_key: str, email: str) -> User:
    """Ties a login that is here already to someone at the desk: a new owner's, or one from a CARDLOT on a PC. The desk
    asks this once they used the link that whoever runs the server had made for them."""
    user = session.scalar(select(User).where(func.lower(User.username) == username.strip().lower()))
    if user is None:
        raise NotFound(f"There is no login {username} at this business.")
    if why := auth.why_shut(session, user):
        raise BookkeepingError(why)
    user.desk_key = desk_key
    _take_email(session, user, email)
    audit.log(session, None, "user.let_in", "user", user.id, user.username)
    return user


def _take_email(session: Session, user: User, email: str) -> None:
    cleaned = password_links.clean_email(email)
    if not session.scalar(select(User.id).where(User.email == cleaned, User.id != user.id)):
        user.email = cleaned


# Restoring a backup


@dataclass(frozen=True)
class DeskKey:
    username: str
    desk_key: str
    is_owner: bool
    last_day: date | None = None


def keys_in(database: Path) -> list[DeskKey]:
    """Of everyone who can get in now, so not of who was switched off: in the backup they may be on again. Read without
    SQLAlchemy, because the books may be damaged or older."""
    query = """SELECT username, desk_key, role = 'APPROVER', last_day FROM users
               WHERE desk_key IS NOT NULL AND switched_off_at IS NULL ORDER BY id"""
    try:
        with closing(sqlite3.connect(f"{database.resolve().as_uri()}?mode=ro", uri=True)) as books:
            return [
                DeskKey(name, key, bool(is_owner), date.fromisoformat(last_day) if last_day else None)
                for name, key, is_owner, last_day in books.execute(query)
            ]
    except sqlite3.Error:
        return []


def keep_keys(session: Session, keys: list[DeskKey]) -> None:
    """After a restore: who gets in never comes from a backup, which may be another business's. Everyone keeps the login
    with their own username, and its last day. When that leaves no owner, as with the books of a PC, the owner from
    before gets the first approver's login: they are the one who put these books here."""
    session.execute(update(User).values(desk_key=None))
    for key in keys:
        session.execute(
            update(User).where(User.username == key.username).values(desk_key=key.desk_key, last_day=key.last_day)
        )
    session.flush()
    working = select(User).where(User.role == Role.APPROVER, User.switched_off_at.is_(None)).order_by(User.id)
    approvers = session.scalars(working).all()
    owners_key = next((key.desk_key for key in keys if key.is_owner), None)
    if owners_key and approvers and not any(user.desk_key for user in approvers):
        session.execute(update(User).where(User.desk_key == owners_key).values(desk_key=None))
        approvers[0].desk_key = owners_key
