"""The start of a new business on a server that holds several (#443): its name and its first owner."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Role, User
from . import business, invitations


def first_owner(session: Session, business_name: str, username: str, display_name: str) -> None:
    """Only while the business has no logins at all. Nobody can use this one until the owner is let in (desk_people)."""
    if session.scalar(select(User.id)) is not None:
        raise BookkeepingError("This business has an owner already.")
    profile = business.profile(session)
    profile.display_name = business_name
    session.add(profile)
    owner = User(username=invitations.clean_username(username), display_name=display_name.strip(), role=Role.APPROVER)
    session.add(owner)
    session.flush()
    audit.log(session, None, "user.create", "user", owner.id, f"{owner.username} ({owner.role.value})")
