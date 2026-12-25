"""Sign-in: users, password hashes and session tokens. Standard library only.

The second sign-in step (a code, flowchart B11 B) is still to come; this is the first step.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotSignedIn, PermissionDenied
from ..models import AuthToken, Role, User, as_utc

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
    user = _first_approver(session)
    if user is None:
        try:
            user = _create_default_user(session)
        except IntegrityError:  # two browser requests at the very first start: the other one just made this user
            session.rollback()
            user = _first_approver(session)
            if user is None:
                raise
    audit.log(session, user, "user.auto_sign_in", "user", user.id, "sign-in is off (CARDLOT_SIGN_IN)")
    return _start_session(session, user), user


def _first_approver(session: Session) -> User | None:
    return session.scalars(select(User).where(User.role == Role.APPROVER).order_by(User.id)).first()


def _create_default_user(session: Session) -> User:
    """A new install has no users, but every entry records who made it. This one has no password, so nobody can
    sign in as it once sign-in is on."""
    user = User(username=DEFAULT_USERNAME, display_name=DEFAULT_DISPLAY_NAME, role=Role.APPROVER)
    session.add(user)
    session.flush()
    audit.log(session, None, "user.create", "user", user.id, f"{user.username} ({user.role.value})")
    return user


MAX_DISPLAY_NAME = 60


def rename(session: Session, user: User, display_name: str) -> User:
    """Settings › Account: the name the app shows for this person. Written to the audit log."""
    name = " ".join(display_name.split())
    if not name:
        raise BookkeepingError("Please enter a name.")
    if len(name) > MAX_DISPLAY_NAME:
        raise BookkeepingError(f"Names can be at most {MAX_DISPLAY_NAME} characters.")
    if name != user.display_name:
        audit.log(session, user, "user.rename", "user", user.id, f"{user.display_name or user.username} -> {name}")
        user.display_name = name
    return user


def change_password(session: Session, user: User, current: str, new: str, keep_token: str) -> None:
    """Settings › Account: a new password, after the current one. Signs out this person's other sessions and keeps
    the one making the change (keep_token). A wrong current password is a plain error, not a sign-out."""
    if not user.password_hash:
        raise BookkeepingError(
            "This login has no password yet, so there is nothing to change. The approver can set one."
        )
    if not verify_password(current, user.password_hash):
        raise BookkeepingError("The current password is wrong.")
    if len(new) < MIN_PASSWORD_LENGTH:
        raise BookkeepingError(f"Passwords need at least {MIN_PASSWORD_LENGTH} characters.")
    if new == current:
        raise BookkeepingError("The new password is the same as the current one.")
    user.password_hash = hash_password(new)
    others = session.scalars(
        select(AuthToken).where(AuthToken.user_id == user.id, AuthToken.token_hash != _hash_token(keep_token))
    ).all()
    for other in others:
        session.delete(other)
    audit.log(session, user, "user.password_change", "user", user.id, f"signed out {len(others)} other session(s)")


def user_for_token(session: Session, token: str) -> User:
    found = session.scalars(select(AuthToken).where(AuthToken.token_hash == _hash_token(token))).first()
    if found is None or as_utc(found.expires_at) < datetime.now(UTC):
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


def set_role(session: Session, approver: User, person: User, role: Role) -> User:
    """Settings › Users and roles: only the approver changes roles, and CARDLOT always keeps one approver. The role is
    read from the database on every request, so the change applies at once."""
    if approver.role != Role.APPROVER:
        raise PermissionDenied("Only the approver can change roles.")
    if person.role == Role.APPROVER and role != Role.APPROVER:
        approvers = session.scalar(select(func.count()).select_from(User).where(User.role == Role.APPROVER))
        if approvers <= 1:
            raise BookkeepingError("CARDLOT needs at least one approver, or nobody could post or lock the books.")
    if role != person.role:
        audit.log(session, approver, "user.role", "user", person.id, f"{person.username}: {person.role} -> {role}")
        person.role = role
    return person
