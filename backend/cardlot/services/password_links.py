"""A forgotten password (#438): a link that lets its owner pick a new one. It works once and for an hour, and only its
hash is stored, so a leaked database opens nothing.

https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html
"""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import PasswordLink, SignInTry, User, as_utc
from . import auth

WORKS_FOR = timedelta(hours=1)
MAX_PER_HOUR = 3  # so nobody's mailbox is flooded
TOKEN_BYTES = 32
MAX_EMAIL_LENGTH = 254
EMAIL = re.compile(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+")
# The token comes after the #, which browsers keep to themselves: it is in no server's log.
PAGE = "/#/new-password/"
SUBJECT = "Pick a new CARDLOT password"
MAIL = """Someone asked for a new password for your CARDLOT login, {username}.

Pick one here, within an hour:
{link}

Wasn't it you? Then do nothing: your password stays as it is.
"""


def clean_email(email: str) -> str:
    cleaned = email.strip().lower()
    if len(cleaned) > MAX_EMAIL_LENGTH or not EMAIL.fullmatch(cleaned):
        raise BookkeepingError("That is not an email address.")
    return cleaned


def save_email(session: Session, user: User, email: str) -> None:
    """Settings › Account. The route asks for the password first, because whoever reads this mailbox can get in."""
    cleaned = clean_email(email) if email.strip() else ""
    if cleaned and session.scalar(select(User.id).where(User.email == cleaned, User.id != user.id)):
        raise BookkeepingError("Someone else here uses that email address already.")
    if cleaned != (user.email or ""):
        user.email = cleaned or None
        session.execute(delete(PasswordLink).where(PasswordLink.user_id == user.id))
        audit.log(session, user, "user.email", "user", user.id)


def link_for_email(session: Session, email: str, address: str) -> tuple[User, str] | None:
    """The person with this email and a new link, or None. Never tell the browser which of the two it was."""
    cleaned = email.strip().lower()
    user = session.scalar(select(User).where(User.email == cleaned)) if cleaned else None
    if user is None or auth.why_shut(session, user):
        return None
    since = datetime.now(UTC) - timedelta(hours=1)
    asked = select(func.count()).where(PasswordLink.user_id == user.id, PasswordLink.made_at > since)
    if session.scalar(asked) >= MAX_PER_HOUR:
        return None
    return user, new_link(session, user, address)


def new_link(session: Session, user: User, address: str) -> str:
    if why := auth.why_shut(session, user):
        raise BookkeepingError(why)
    token = secrets.token_hex(TOKEN_BYTES)  # letters and digits only: mail apps leave a "-" at the end out of a link
    session.add(PasswordLink(user_id=user.id, token_hash=hash_token(token), made_at=datetime.now(UTC)))
    audit.log(session, None, "user.password_link", "user", user.id, user.username)
    return address.rstrip("/") + PAGE + token


def use(session: Session, token: str, new_password: str, leaked: auth.LeakedCheck) -> User:
    """Sets the password, ends every session of this person and every other link, and lifts the wait after wrong
    passwords. A password that is refused leaves the link working."""
    link = session.scalar(select(PasswordLink).where(PasswordLink.token_hash == hash_token(token)))
    if link is None or as_utc(link.made_at) < datetime.now(UTC) - WORKS_FOR:
        raise BookkeepingError("This link was used already or is too old. Ask for a new one.")
    auth.check_new_password(new_password, leaked)
    # Deleting is what uses it up: of two at the same moment, only one finds it still there.
    if session.execute(delete(PasswordLink).where(PasswordLink.id == link.id)).rowcount != 1:
        raise BookkeepingError("This link was used already or is too old. Ask for a new one.")
    user = session.get(User, link.user_id)
    session.execute(delete(PasswordLink).where(PasswordLink.user_id == user.id))
    session.execute(delete(SignInTry).where(SignInTry.username == user.username.lower(), SignInTry.worked.is_(False)))
    auth.set_password(session, user, new_password)
    return user


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
