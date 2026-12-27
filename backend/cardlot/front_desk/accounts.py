"""Who signs in at the front desk, and which businesses each of them may enter (#443).

A person has one email address, password and second step here, however many businesses they work at. These use the same
tables and rules as a CARDLOT on a PC, in the desk's own small database; ``User.username`` is then the email address.
What someone may do is not here: each business has their role, and refuses them itself once they are switched off.
"""

from __future__ import annotations

import secrets
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import DateTime, ForeignKey, MetaData, String, delete, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, make_transient, mapped_column

from .. import audit
from ..db import init_tables, make_engine
from ..errors import BookkeepingError
from ..models import (
    AuditLog,
    AuthToken,
    BusinessProfile,
    BusinessRole,
    KnownDevice,
    PasswordLink,
    RecoveryCode,
    SecondStep,
    SignInTry,
    User,
)
from ..services import invitations, password_links
from .businesses import LIST_FILE

KEY_BYTES = 32
NEW_EMAIL_PAGE = "/#/new-email/"  # after the #, as in password_links.PAGE


class DeskBase(DeclarativeBase):
    """Tables that only the desk has. In a file with the ones above, but no business ever gets them."""

    metadata = MetaData()


class Membership(DeskBase):
    """Someone may enter a business. ``desk_key`` is what that business knows them by (``User.desk_key``)."""

    __tablename__ = "memberships"

    user_id: Mapped[int] = mapped_column(ForeignKey(User.id, ondelete="CASCADE"), primary_key=True)
    business_number: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    desk_key: Mapped[str] = mapped_column(String(64), unique=True)
    # As the business said when they last came in: their role there can't do without a second step.
    needs_second_step: Mapped[bool] = mapped_column(default=False)


class PickedBusiness(DeskBase):
    """The business a session is in. The browser never says which, so it can't ask for another one's things."""

    __tablename__ = "picked_businesses"

    auth_token_id: Mapped[int] = mapped_column(ForeignKey(AuthToken.id, ondelete="CASCADE"), primary_key=True)
    business_number: Mapped[int]
    account: Mapped[str] = mapped_column(String(80))  # deps.account_of, as that business says it


class LoginLink(DeskBase):
    """A link with which someone gets a login that is there already at a business: a new owner, or someone from a
    CARDLOT on a PC. An address alone is never enough, because nobody proves one before they get a login."""

    __tablename__ = "login_links"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    business_number: Mapped[int]
    username: Mapped[str] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class NewEmail(DeskBase):
    """An address someone wants to change to, until they open the link that was sent there."""

    __tablename__ = "new_emails"

    user_id: Mapped[int] = mapped_column(ForeignKey(User.id, ondelete="CASCADE"), primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    email: Mapped[str] = mapped_column(String(254))
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Operator(DeskBase):
    """Someone who may make new businesses on this server."""

    __tablename__ = "operators"

    user_id: Mapped[int] = mapped_column(ForeignKey(User.id, ondelete="CASCADE"), primary_key=True)


class Helper(DeskBase):
    """Someone of CARDLOT support, who may look inside a business while its owner allows it (services/support.py)."""

    __tablename__ = "helpers"

    user_id: Mapped[int] = mapped_column(ForeignKey(User.id, ondelete="CASCADE"), primary_key=True)


SHARED_TABLES = [
    model.__table__
    for model in (
        BusinessRole,  # always empty here, as is the next one: tables and rules above refer to them
        BusinessProfile,
        User,
        AuthToken,
        KnownDevice,
        PasswordLink,
        SecondStep,
        RecoveryCode,
        SignInTry,
        AuditLog,
    )
]
OWN_TABLES = [model.__table__ for model in (Membership, PickedBusiness, LoginLink, NewEmail, Operator, Helper)]


def open_database(desk_dir: Path) -> Engine:
    engine = make_engine(f"sqlite:///{desk_dir / LIST_FILE}")
    init_tables(engine, [*SHARED_TABLES, *OWN_TABLES])
    return engine


def forget_person(session: Session, person: User) -> None:
    """Someone who was added a moment ago and then couldn't join after all."""
    session.delete(person)


def new_key() -> str:
    return secrets.token_hex(KEY_BYTES)


def find(session: Session, email: str) -> User | None:
    return session.scalar(select(User).where(User.email == email.strip().lower()))


def add_person(session: Session, email: str, name: str, password_hash: str = "") -> User:
    cleaned = password_links.clean_email(email)
    person = User(username=cleaned, email=cleaned, display_name=name.strip(), password_hash=password_hash)
    session.add(person)
    session.flush()
    audit.log(session, None, "user.create", "user", person.id, cleaned)
    return person


def add_membership(session: Session, person: User, number: int, desk_key: str) -> None:
    """Also for someone who worked there before, whom the business then knows by the new key."""
    leave(session, person.id, number)
    session.add(Membership(user_id=person.id, business_number=number, desk_key=desk_key))
    audit.log(session, None, "membership.add", "business", number, person.username)


def leave(session: Session, person_id: int, number: int) -> None:
    session.execute(delete(Membership).where(Membership.user_id == person_id, Membership.business_number == number))


def memberships(session: Session, person: User) -> list[Membership]:
    mine = select(Membership).where(Membership.user_id == person.id)
    return list(session.scalars(mine.order_by(Membership.business_number)))


def needs_second_step(session: Session, person: User) -> bool:
    if is_operator(session, person) or is_helper(session, person):
        return True
    return any(each.needs_second_step for each in memberships(session, person))


def is_operator(session: Session, person: User) -> bool:
    return session.get(Operator, person.id) is not None


def make_operator(session: Session, person: User) -> None:
    session.merge(Operator(user_id=person.id))
    audit.log(session, None, "operator.add", "user", person.id, person.username)


def is_helper(session: Session, person: User) -> bool:
    return session.get(Helper, person.id) is not None


def make_helper(session: Session, person: User, helps: bool) -> None:
    if helps == is_helper(session, person):
        return
    if helps:
        session.add(Helper(user_id=person.id))
    else:
        session.delete(session.get(Helper, person.id))
    audit.log(session, None, "helper.add" if helps else "helper.remove", "user", person.id, person.username)


def session_row(session: Session, token: str) -> AuthToken:
    """Of a token that ``auth.user_for_token`` accepted."""
    return session.scalars(select(AuthToken).where(AuthToken.token_hash == password_links.hash_token(token))).one()


def pick(session: Session, token: str, number: int, account: str) -> None:
    session.merge(PickedBusiness(auth_token_id=session_row(session, token).id, business_number=number, account=account))


def picked(session: Session, token: str) -> PickedBusiness | None:
    return session.get(PickedBusiness, session_row(session, token).id)


def new_login_link(session: Session, number: int, username: str, name: str, email: str, address: str) -> str:
    """Works once, for as long as an invitation. The one from before for the same login stops working."""
    username = username.strip().lower()
    same = (LoginLink.business_number == number, LoginLink.username == username)
    session.execute(delete(LoginLink).where(*same))
    token = f"{number}-{secrets.token_hex(KEY_BYTES)}"
    session.add(
        LoginLink(
            token_hash=password_links.hash_token(token),
            business_number=number,
            username=username,
            name=name.strip() or username,
            email=password_links.clean_email(email),
            made_at=datetime.now(UTC),
        )
    )
    audit.log(session, None, "login_link.send", "business", number, username)
    return address.rstrip("/") + invitations.PAGE + token


def login_link(session: Session, token: str) -> LoginLink | None:
    since = datetime.now(UTC) - invitations.WORKS_FOR
    found = select(LoginLink).where(LoginLink.token_hash == password_links.hash_token(token), LoginLink.made_at > since)
    return session.scalar(found)


def use_up(session: Session, link: LoginLink) -> None:
    """Of two at the same moment, only one finds it still there."""
    session.expunge(link)
    if session.execute(delete(LoginLink).where(LoginLink.id == link.id)).rowcount != 1:
        raise BookkeepingError(invitations.GONE)


def put_back(session: Session, link: LoginLink) -> None:
    make_transient(link)
    session.add(link)


def ask_new_email(session: Session, person: User, email: str, address: str) -> str:
    """The link to send there."""
    token = secrets.token_hex(KEY_BYTES)
    hashed, now = password_links.hash_token(token), datetime.now(UTC)
    session.merge(NewEmail(user_id=person.id, token_hash=hashed, email=email, made_at=now))
    return address.rstrip("/") + NEW_EMAIL_PAGE + token


def confirm_new_email(session: Session, token: str) -> tuple[User, str]:
    """They opened the link, so the mailbox is theirs. Answers who, and the address from before."""
    since = datetime.now(UTC) - password_links.WORKS_FOR
    hashed = password_links.hash_token(token)
    asked = session.scalar(select(NewEmail).where(NewEmail.token_hash == hashed, NewEmail.made_at > since))
    if asked is None:
        raise BookkeepingError("This link was used already or is too old. Change your address again.")
    person = session.get(User, asked.user_id)
    before = person.email
    password_links.save_email(session, person, asked.email)
    person.username = person.email
    session.delete(asked)
    return person, before


def load(session: Session, email: str) -> User:
    person = find(session, email)
    if person is None:
        raise BookkeepingError(f"Nobody signs in here as {email}.")
    return person
