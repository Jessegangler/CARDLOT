"""Sign-in: users, password hashes and session tokens. Standard library only.

The second sign-in step (a code, flowchart B11 B) is still to come; this is the first step.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotSignedIn, PermissionDenied
from ..leaked_passwords import is_leaked
from ..models import AuthToken, Role, User, as_utc

SESSION_LENGTH = timedelta(hours=12)
PASSWORD_HASH_NAME = "sha256"
PASSWORD_ITERATIONS = 600_000
SALT_BYTES = 16
TOKEN_BYTES = 32
# NIST's length for a password without a second sign-in step (SP 800-63B-4). Older, shorter ones keep working.
MIN_PASSWORD_LENGTH = 15
DEFAULT_USERNAME = "cardlot"
DEFAULT_DISPLAY_NAME = "CARDLOT"
WRONG_LOGIN_MESSAGE = "Wrong username or password."

# Says whether a new password is known from a break-in. Tests give their own, so they never go online.
LeakedCheck = Callable[[str], bool]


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


# Checked when nobody has the username, so the answer takes as long and doesn't tell which logins exist.
_NOBODYS_HASH = hash_password(secrets.token_hex(SALT_BYTES))


@dataclass(frozen=True)
class SignedInFrom:
    """Where a session was started, to show in "Where you're signed in"."""

    browser: str
    address: str


def check_new_password(password: str, leaked: LeakedCheck) -> None:
    """Long and not known from a break-in. No rules about capitals or symbols: they make passwords harder to remember,
    not to guess."""
    if len(password) < MIN_PASSWORD_LENGTH:
        raise BookkeepingError(
            f"Passwords need at least {MIN_PASSWORD_LENGTH} characters. A few words in a row is easy to remember."
        )
    if leaked(password):
        raise BookkeepingError("This password is on a public list of leaked passwords. Pick another one.")


def create_user(
    session: Session,
    username: str,
    password: str,
    role: Role,
    display_name: str = "",
    leaked: LeakedCheck = is_leaked,
) -> User:
    check_new_password(password, leaked)
    if session.scalars(select(User).where(User.username == username)).first():
        raise BookkeepingError(f"User {username} already exists.")
    user = User(username=username, display_name=display_name, role=role, password_hash=hash_password(password))
    session.add(user)
    session.flush()
    audit.log(session, None, "user.create", "user", user.id, f"{username} ({role.value})")
    return user


def sign_in(
    session: Session, username: str, password: str, signed_in_from: SignedInFrom | None = None
) -> tuple[str, User]:
    """Check the password and return a new session token (shown once) and the user."""
    user = session.scalars(select(User).where(User.username == username)).first()
    right = verify_password(password, user.password_hash if user and user.password_hash else _NOBODYS_HASH)
    if user is None or not right:
        raise NotSignedIn(WRONG_LOGIN_MESSAGE)
    audit.log(session, user, "user.sign_in", "user", user.id)
    return _start_session(session, user, signed_in_from), user


def auto_sign_in(session: Session, signed_in_from: SignedInFrom | None = None) -> tuple[str, User]:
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
    return _start_session(session, user, signed_in_from), user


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


def check_current_password(user: User, current: str) -> None:
    """Before changing the password. A wrong one is a plain error, not a sign-out."""
    if not user.password_hash:
        raise BookkeepingError(
            "This login has no password yet, so there is nothing to change. The approver can set one."
        )
    if not verify_password(current, user.password_hash):
        raise BookkeepingError("The current password is wrong.")


def change_password(
    session: Session, user: User, current: str, new: str, keep_token: str, leaked: LeakedCheck = is_leaked
) -> None:
    """Settings › Account: a new password, after the current one. Signs out this person's other sessions and keeps
    the one making the change (keep_token)."""
    check_current_password(user, current)
    if new == current:
        raise BookkeepingError("The new password is the same as the current one.")
    check_new_password(new, leaked)
    user.password_hash = hash_password(new)
    ended = _end_other_sessions(session, user, keep_token)
    audit.log(session, user, "user.password_change", "user", user.id, f"signed out {ended} other session(s)")


def open_sessions(session: Session, user: User) -> list[AuthToken]:
    """Where this person is signed in now, the newest first."""
    return list(
        session.scalars(
            select(AuthToken)
            .where(AuthToken.user_id == user.id, AuthToken.expires_at > datetime.now(UTC))
            .order_by(AuthToken.id.desc())
        )
    )


def is_session_of(found: AuthToken, token: str) -> bool:
    return found.token_hash == _hash_token(token)


def sign_out_others(session: Session, user: User, keep_token: str) -> int:
    """Settings › Account: ends this person's other sessions at once. Answers how many."""
    ended = _end_other_sessions(session, user, keep_token)
    if ended:
        audit.log(session, user, "user.sign_out_others", "user", user.id, f"{ended} other session(s)")
    return ended


def _end_other_sessions(session: Session, user: User, keep_token: str) -> int:
    """Counts only the ones that were still open; the ones that had run out go too."""
    ended = sum(not is_session_of(found, keep_token) for found in open_sessions(session, user))
    session.execute(
        delete(AuthToken).where(AuthToken.user_id == user.id, AuthToken.token_hash != _hash_token(keep_token))
    )
    return ended


def user_for_token(session: Session, token: str) -> User:
    found = session.scalars(select(AuthToken).where(AuthToken.token_hash == _hash_token(token))).first()
    if found is None or as_utc(found.expires_at) < datetime.now(UTC):
        raise NotSignedIn("Please sign in again.")
    return session.get(User, found.user_id)


def sign_out(session: Session, token: str) -> None:
    found = session.scalars(select(AuthToken).where(AuthToken.token_hash == _hash_token(token))).first()
    if found is not None:
        session.delete(found)


def _start_session(session: Session, user: User, signed_in_from: SignedInFrom | None) -> str:
    """Store a new session token for the user (hashed) and return the token, which is shown only once."""
    token = secrets.token_urlsafe(TOKEN_BYTES)
    now = datetime.now(UTC)
    session.add(
        AuthToken(
            token_hash=_hash_token(token),
            user_id=user.id,
            expires_at=now + SESSION_LENGTH,
            started_at=now,
            browser=signed_in_from.browser if signed_in_from else None,
            address=signed_in_from.address if signed_in_from else None,
        )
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
