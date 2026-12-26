"""The start of a new business on a server that holds several (#443): its name and its first owner."""

from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Role, User
from . import business, password_links

USERNAME = re.compile(r"[a-z0-9][a-z0-9._@+-]{0,79}")


def first_owner(session: Session, business_name: str, username: str, display_name: str, address: str) -> str:
    """Answers a link with which the owner picks a password; until then nobody can sign in. Only while the business has
    no logins at all, so this can never let anyone in at a business that has started."""
    if session.scalar(select(User.id)) is not None:
        raise BookkeepingError("This business has an owner already.")
    cleaned = username.strip().lower()
    if not USERNAME.fullmatch(cleaned):
        raise BookkeepingError("A username is one word of letters and digits, such as sam.")
    profile = business.profile(session)
    profile.display_name = business_name
    session.add(profile)
    owner = User(username=cleaned, display_name=display_name.strip(), role=Role.APPROVER)
    session.add(owner)
    session.flush()
    audit.log(session, None, "user.create", "user", owner.id, f"{owner.username} ({owner.role.value})")
    return password_links.new_link(session, owner, address)
