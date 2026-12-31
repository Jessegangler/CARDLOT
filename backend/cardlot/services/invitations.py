"""Asking someone to join (#581). They get a link that works once, for a week, and pick their own username and password.
Only the link's hash is stored, so a leaked database lets nobody in.

What the sender may give is checked again when the link is used: someone who was switched off, or may do less by now,
can't leave a way in behind.
"""

from __future__ import annotations

import re
import secrets
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..errors import BookkeepingError, NotFound
from ..models import Invitation, Role, User, as_utc
from ..permissions import Permission, beyond, may, permissions_of
from . import auth, business, people, roles
from .password_links import TOKEN_BYTES, clean_email, hash_token

WORKS_FOR = timedelta(days=7)
# After the #, as in password_links.PAGE, so it is in no server's log.
PAGE = "/#/invitation/"
SUBJECT = "You are invited to CARDLOT"
MAIL = """{sender} invites you to work in CARDLOT for {business}. Your role: {role}.

Pick your username and password here, within {days} days:
{link}
{until}
The link works once and is only for you. Don't know {sender}? Then do nothing.
"""
GONE = "This invitation was used already, was cancelled or is too old. Ask for a new one."
# To-dos and sticky notes are kept under the username, and have room for 40 characters.
USERNAME = re.compile(r"[a-z0-9][a-z0-9._-]{1,39}")
# History signs what CARDLOT does by itself as "system", and a new install makes the other one.
NOT_FOR_PEOPLE = {"system", auth.DEFAULT_USERNAME}


def waiting(session: Session) -> list[Invitation]:
    """Also the ones that stopped working, so they can be sent again."""
    return list(session.scalars(select(Invitation).order_by(Invitation.id)))


def invite(
    session: Session,
    actor: User,
    *,
    name: str,
    email: str,
    role: Role | None = None,
    business_role_id: int | None = None,
    last_day: date | None = None,
    address: str,
    business_id: str = "",
) -> tuple[Invitation, str]:
    """Answers the link too. It is shown or emailed once, and can't be looked up later."""
    roles.one_at_a_time(session, actor)
    role, business_role = roles.picked(session, role, business_role_id)
    invitation = Invitation(
        name=auth.clean_name(name), email=clean_email(email), role=role, business_role=business_role
    )
    people.check_last_day(session, last_day, role)
    invitation.last_day = last_day
    _check_email_is_free(session, invitation.email)
    if session.scalar(select(Invitation.id).where(Invitation.email == invitation.email)):
        raise BookkeepingError("This address has an invitation already. Send that one again, or cancel it.")
    link = _new_link(session, actor, invitation, address, business_id)
    session.add(invitation)
    session.flush()
    return invitation, link


def send_again(
    session: Session, actor: User, invitation_id: int, address: str, business_id: str = ""
) -> tuple[Invitation, str]:
    """A new link for another week. The one from before stops working."""
    roles.one_at_a_time(session, actor)
    invitation = _load(session, invitation_id)
    people.check_last_day(session, invitation.last_day, invitation.role)
    _check_email_is_free(session, invitation.email)
    link = _new_link(session, actor, invitation, address, business_id)
    session.flush()
    return invitation, link


def cancel(session: Session, actor: User, invitation_id: int) -> None:
    roles.one_at_a_time(session, actor)
    invitation = _load(session, invitation_id)
    audit.log(session, actor, "invitation.cancel", "invitation", invitation.id, invitation.name)
    session.delete(invitation)
    session.flush()


def mail_text(session: Session, invitation: Invitation, link: str) -> str:
    sender = invitation.invited_by
    return MAIL.format(
        sender=sender.display_name or sender.username,
        business=business.known_as(session),
        role=role_name(invitation),
        days=WORKS_FOR.days,
        link=link,
        until=f"\nYour login works through {invitation.last_day}.\n" if invitation.last_day else "",
    )


def role_name(invitation: Invitation) -> str:
    return invitation.business_role.name if invitation.business_role else invitation.role.value


def still_works(session: Session, invitation: Invitation) -> bool:
    sender = invitation.invited_by
    return (
        as_utc(invitation.made_at) > datetime.now(UTC) - WORKS_FOR
        and not auth.why_shut(session, sender)
        and may(sender, Permission.PEOPLE)
        and not beyond(_permissions(invitation), permissions_of(sender))
        and (invitation.last_day is None or business.today(session) <= invitation.last_day)
    )


def find(session: Session, token: str) -> Invitation:
    """For the page behind the link."""
    invitation = session.scalar(select(Invitation).where(Invitation.token_hash == hash_token(token)))
    if invitation is None or not still_works(session, invitation):
        raise BookkeepingError(GONE)
    return invitation


def accept(session: Session, token: str, username: str, password: str, leaked: auth.LeakedCheck) -> User:
    """Makes the login. It never touches one that exists. A username or password that is refused leaves the link
    working."""
    username = clean_username(username)
    find(session, token)
    # Both take a moment, so they are done before anyone else has to wait.
    auth.check_new_password(password, leaked)
    return _join(session, token, username, password_hash=auth.hash_password(password))


def accept_at_desk(session: Session, token: str, username: str, desk_key: str) -> User:
    """The same for someone who signs in at the front desk (#443), which knows their password."""
    return _join(session, token, clean_username(username), desk_key=desk_key)


def clean_username(username: str) -> str:
    username = username.strip().lower()
    if not USERNAME.fullmatch(username):
        raise BookkeepingError("Pick a username of 2 to 40 letters and digits. A dot, dash or underscore is fine too.")
    return username


def _join(session: Session, token: str, username: str, password_hash: str = "", desk_key: str | None = None) -> User:
    start_transaction(session)
    session.expire_all()  # what was read before the wait may have changed
    invitation = find(session, token)
    _check_email_is_free(session, invitation.email)
    if username in NOT_FOR_PEOPLE or session.scalar(select(User.id).where(func.lower(User.username) == username)):
        raise BookkeepingError(f"The username {username} is taken. Pick another one.")
    roles.check_figures(_permissions(invitation))
    business_role = invitation.business_role
    user = User(
        username=username,
        display_name=invitation.name,
        email=invitation.email,
        role=business_role.started_from if business_role else invitation.role,
        business_role=business_role,
        password_hash=password_hash,
        desk_key=desk_key,
        last_day=invitation.last_day,
    )
    said = f"{username} ({role_name(invitation)})"
    # Deleting is what uses it up: of two at the same moment, only one finds it still there.
    if session.execute(delete(Invitation).where(Invitation.id == invitation.id)).rowcount != 1:
        raise BookkeepingError(GONE)
    session.add(user)
    session.flush()
    audit.log(session, user, "user.join", "user", user.id, said)
    return user


def _permissions(invitation: Invitation) -> frozenset[Permission]:
    return roles.base_of(invitation.role, invitation.business_role)


def _new_link(session: Session, actor: User, invitation: Invitation, address: str, business_id: str) -> str:
    permissions = _permissions(invitation)
    roles.check_may_give(actor, permissions)
    roles.check_figures(permissions)
    token = secrets.token_hex(TOKEN_BYTES)
    if business_id:  # tells the front desk where to ask (#443); only that business can say whether it is right
        token = f"{business_id}-{token}"
    invitation.token_hash, invitation.made_at, invitation.invited_by = hash_token(token), datetime.now(UTC), actor
    audit.log(session, actor, "invitation.send", "invitation", "", f"{invitation.name} ({role_name(invitation)})")
    return address.rstrip("/") + PAGE + token


def _check_email_is_free(session: Session, email: str) -> None:
    has_it = session.scalar(select(User).where(User.email == email))
    if has_it is not None:
        name = has_it.display_name or has_it.username
        off = ", which is switched off. Switch it on again instead" if has_it.switched_off_at else ""
        raise BookkeepingError(f"This address belongs to the login of {name} already{off}.")


def _load(session: Session, invitation_id: int) -> Invitation:
    invitation = session.get(Invitation, invitation_id)
    if invitation is None:
        raise NotFound("This invitation isn't there any more: it was used or cancelled.")
    return invitation
