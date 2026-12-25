"""Seeing CARDLOT as someone else (#583): an owner looks at the pages of a person they gave a role, to check what that
person sees. It belongs to one session, so every page, picture and download in that browser agrees.

It is only for looking. deps.check_permission refuses anything that saves until ``stop``, and the person's own login
stays theirs. Nobody sees more this way than with their own role: that is asked again on every request.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import AuthToken, User
from ..permissions import Permission, permissions_of, require
from .auth import open_session, user_for_token


def start(session: Session, actor: User, token: str, person_id: int) -> User:
    person = session.get(User, person_id)
    if person is None:
        raise NotFound(f"No user {person_id}.")
    if person.id == actor.id:
        raise BookkeepingError("That is you already.")
    _check_may_see(actor, person)
    open_session(session, token).seeing_as_id = person.id
    audit.log(session, actor, "user.see_as", "user", person.id, person.username)
    return person


def stop(session: Session, token: str) -> None:
    open_session(session, token).seeing_as_id = None


def person_shown(session: Session, token: str) -> User:
    """Whose CARDLOT this session shows: the signed-in person's own, or that of the one they see it as."""
    actor = user_for_token(session, token)
    seeing_as_id = _seeing_as_id(session, token)
    if seeing_as_id is None:
        return actor
    person = session.get(User, seeing_as_id)
    _check_may_see(actor, person)
    return person


def is_on(session: Session, token: str) -> bool:
    return _seeing_as_id(session, token) is not None


def _seeing_as_id(session: Session, token: str) -> int | None:
    found: AuthToken = open_session(session, token)
    return found.seeing_as_id


def _check_may_see(actor: User, person: User) -> None:
    require(actor, "see CARDLOT as someone else", Permission.PEOPLE)
    if not permissions_of(person) <= permissions_of(actor):
        name = person.display_name or person.username
        raise PermissionDenied(f"{name} may do more than you, so you can't see CARDLOT as them.")
