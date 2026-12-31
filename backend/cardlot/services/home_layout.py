"""Which boxes each person has on Home, and in what order (#439): their own choice, or else what the owner set for their
role, or else the way CARDLOT starts (an empty layout).

The screen decides what is in a layout and leaves out what a role may not see (frontend home/homeBoxes.ts), so a new box
needs no change here. A layout only hides: what a person may see is permissions.py.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from ..errors import NotFound, PermissionDenied
from ..models import BusinessChoice, BusinessRole, Role, User, ViewSettings
from ..permissions import Permission, require
from . import business_choices

HOME = "home"  # the ViewSettings row. Not one of view_settings.VIEWS: those can be saved past a lock.
ROLE_LAYOUTS = "home_by_role"


@dataclass(frozen=True)
class RoleHome:
    layout: dict
    is_locked: bool


@dataclass(frozen=True)
class Home:
    layout: dict
    is_own: bool
    is_locked: bool


def home_of(session: Session, user: User) -> Home:
    set_for_role = by_role(session).get(role_key_of(user), RoleHome({}, is_locked=False))
    own = session.get(ViewSettings, (user.id, HOME))
    if own is None or set_for_role.is_locked:
        return Home(set_for_role.layout, is_own=False, is_locked=set_for_role.is_locked)
    return Home(own.settings, is_own=True, is_locked=False)


def save_own(session: Session, user: User, layout: dict | None) -> None:
    """None goes back to what the owner set for the role. A personal choice, so it isn't in the audit log."""
    if home_of(session, user).is_locked:
        raise PermissionDenied("The owner decides what is on Home for your role.")
    own = session.get(ViewSettings, (user.id, HOME))
    if layout is not None:
        session.merge(ViewSettings(user_id=user.id, view=HOME, settings=layout))
    elif own is not None:
        session.delete(own)
    session.flush()


def by_role(session: Session) -> dict[str, RoleHome]:
    """What the owner set, by ready-made role or by the number of one of the business's own roles."""
    row = session.get(BusinessChoice, ROLE_LAYOUTS)
    saved = row.value if row else {}
    return {key: RoleHome(each["layout"], each["is_locked"]) for key, each in saved.items()}


def save_for_role(session: Session, actor: User, role_key: str, home: RoleHome | None) -> None:
    """For everyone with the role, from the next time they open CARDLOT. None goes back to the way CARDLOT starts."""
    require(actor, "decide what is on Home for others", Permission.PEOPLE)
    name = role_name(session, role_key)
    homes = {key: vars(each) for key, each in by_role(session).items() if key != role_key}
    said = "back to standard"
    if home is not None:
        homes[role_key] = vars(home)
        said = "changed and locked" if home.is_locked else "changed"
    business_choices.save(session, actor, ROLE_LAYOUTS, homes, f"Home of {name}: {said}")


def forget_role(session: Session, actor: User, role: BusinessRole) -> None:
    """Before a role is deleted: a later one can get its number, and would get its Home."""
    if str(role.id) in by_role(session):
        save_for_role(session, actor, str(role.id), None)


def role_key_of(user: User) -> str:
    return user.role.value if user.business_role_id is None else str(user.business_role_id)


def role_name(session: Session, role_key: str) -> str:
    if role_key in set(Role):
        return role_key
    role = session.get(BusinessRole, int(role_key)) if role_key.isdecimal() else None
    if role is None:
        raise NotFound(f"There is no role {role_key}.")
    return f'"{role.name}"'
