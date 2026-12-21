"""Sign-in: users, password hashes and session tokens. Standard library only.

The second sign-in step (a code, flowchart B11 B) is still to come; this is the first step.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotSignedIn
from ..models import AuthToken, Role, User

SESSION_LENGTH = timedelta(hours=12)
PASSWORD_HASH_NAME = "sha256"
PASSWORD_ITERATIONS = 600_000
SALT_BYTES = 16
TOKEN_BYTES = 32
MIN_PASSWORD_LENGTH = 10
DEFAULT_USERNAME = "cardlot"
DEFAULT_DISPLAY_NAME = "CARDLOT"
WRONG_LOGIN_MESSAGE = "Wrong username or password."


def hash_password(password: str) -> str:
    """Return 'pbkdf2_sha256$iterations$salt$hash', the format verify_password reads."""
    salt = secrets.token_hex(SALT_BYTES)
    digest = hashlib.pbkdf2_hmac(PASSWORD_HASH_NAME, password.encode(), salt.encode(), PASSWORD_ITERATIONS)
    return f"pbkdf2_{PASSWORD_HASH_NAME}${PASSWORD_ITERATIONS}${salt}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iterations, salt, expected = stored_hash.split("$")
    except ValueError:
        return False
    if scheme != f"pbkdf2_{PASSWORD_HASH_NAME}":
        return False
    digest = hashlib.pbkdf2_hmac(PASSWORD_HASH_NAME, password.encode(), salt.encode(), int(iterations))
    return hmac.compare_digest(digest.hex(), expected)


def create_user(session: Session, username: str, password: str, role: Role, display_name: str = "") -> User:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise BookkeepingError(f"Passwords need at least {MIN_PASSWORD_LENGTH} characters.")
    if session.scalars(select(User).where(User.username == username)).first():
        raise BookkeepingError(f"User {username} already exists.")
    user = User(username=username, display_name=display_name, role=role, password_hash=hash_password(password))
    session.add(user)
    session.flush()
    audit.log(session, None, "user.create", "user", user.id, f"{username} ({role.value})")
    return user


def sign_in(session: Session, username: str, password: str) -> tuple[str, User]:
    """Check the password and return a new session token (shown once) and the user."""
    user = session.scalars(select(User).where(User.username == username)).first()
    if user is None or not verify_password(password, user.password_hash):
        raise NotSignedIn(WRONG_LOGIN_MESSAGE)
    audit.log(session, user, "user.sign_in", "user", user.id)
    return _start_session(session, user), user


def auto_sign_in(session: Session) -> tuple[str, User]:
    """While sign-in is off (config CARDLOT_SIGN_IN): a session without a password, as the first approver.
    The route decides whether this is allowed; the audit log records every use."""
    user = session.scalars(select(User).where(User.role == Role.APPROVER).order_by(User.id)).first()
    if user is None:
        user = _create_default_user(session)
    audit.log(session, user, "user.auto_sign_in", "user", user.id, "sign-in is off (CARDLOT_SIGN_IN)")
    return _start_session(session, user), user


def _create_default_user(session: Session) -> User:
    """A new install has no users, but every entry records who made it. This one has no password, so nobody can
    sign in as it once sign-in is on."""
    user = User(username=DEFAULT_USERNAME, display_name=DEFAULT_DISPLAY_NAME, role=Role.APPROVER)
    session.add(user)
    session.flush()
    audit.log(session, None, "user.create", "user", user.id, f"{user.username} ({user.role.value})")
    return user


def user_for_token(session: Session, token: str) -> User:
    found = session.scalars(select(AuthToken).where(AuthToken.token_hash == _hash_token(token))).first()
    if found is None or _as_utc(found.expires_at) < datetime.now(UTC):
        raise NotSignedIn("Please sign in again.")
    return session.get(User, found.user_id)


def sign_out(session: Session, token: str) -> None:
    found = session.scalars(select(AuthToken).where(AuthToken.token_hash == _hash_token(token))).first()
    if found is not None:
        session.delete(found)


def _start_session(session: Session, user: User) -> str:
    """Store a new session token for the user (hashed) and return the token, which is shown only once."""
    token = secrets.token_urlsafe(TOKEN_BYTES)
    session.add(
        AuthToken(token_hash=_hash_token(token), user_id=user.id, expires_at=datetime.now(UTC) + SESSION_LENGTH)
    )
    return token


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _as_utc(moment: datetime) -> datetime:
    """SQLite drops the time zone; every time we store is UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)
