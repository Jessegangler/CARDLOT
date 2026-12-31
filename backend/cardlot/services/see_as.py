"""Seeing CARDLOT as someone else (#583): an owner looks at the pages of a person they gave a role, to check what that
person sees. It belongs to one session, so every page, picture and download in that browser agrees.

It is only for looking. deps.check_permission refuses anything that saves until ``stop``, and the person's own login
stays theirs. Nobody sees more this way than with their own role: that is asked again on every request.
What goes by whose login it is, such as an owner's own tax rate, isn't shown at all (deps.GOES_BY_LOGIN).

Behind a front desk (#443) it is refused (deps.see_as_session): the sessions are at the desk, not at the business.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import User
from ..permissions import Permission, beyond, permissions_of, require
from .auth import open_session, user_for_token, why_shut


def start(session: Session, actor: User, token: str, person_id: int) -> User:
    person = session.get(User, person_id)
    if person is None:
        raise NotFound("This person has no login here any more. Nothing was changed. Load this page again.")
    if person.id == actor.id:
        raise BookkeepingError("That is you already.")
    _check_may_see(session, actor, person)
    open_session(session, token).seeing_as_id = person.id
    audit.log(session, actor, "user.see_as", "user", person.id, person.username)
    return person


def stop(session: Session, token: str) -> bool:
    """Whether they were looking as someone."""
    found = open_session(session, token)
    was_looking = found.seeing_as_id is not None
    found.seeing_as_id = None
    return was_looking


def person_picked(session: Session, token: str) -> User | None:
    """Who this session sees CARDLOT as, also when that isn't allowed any more."""
    seeing_as_id = open_session(session, token).seeing_as_id
    return None if seeing_as_id is None else session.get(User, seeing_as_id)


def person_shown(session: Session, token: str) -> User:
    """Whose CARDLOT this session shows: the signed-in person's own, or that of the one they see it as."""
    actor = user_for_token(session, token)
    person = person_picked(session, token)
    if person is None:
        return actor
    _check_may_see(session, actor, person)
    return person


def _check_may_see(session: Session, actor: User, person: User) -> None:
    require(actor, "see CARDLOT as someone else", Permission.PEOPLE)
    name = person.display_name or person.username
    # Not a NotSignedIn: that would send the one who looks to the sign-in page.
    if why_shut(session, person):
        raise PermissionDenied(f"{name} can't sign in now, so there is nothing to see as them.")
    if beyond(permissions_of(person), permissions_of(actor)):
        raise PermissionDenied(f"{name} may do more than you, so you can't see CARDLOT as them.")
