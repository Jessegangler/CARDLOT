"""Who may do what (#437): giving someone a role, ticking single permissions on or off for them, and the business's own
roles. What each permission is, and the ready-made roles, are in permissions.py.

Rules enforced here:
* nobody gives a permission they don't have, changes someone who may do more than they may, or changes their own;
* there is always at least one owner (the approver role), and an owner can do everything;
* every change is in History. It counts at once, because permissions are read on every request.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import BusinessRole, Invitation, Role, User
from ..permissions import (
    READY_MADE,
    WORDS,
    Permission,
    beyond,
    known,
    out_of_reach,
    permissions_of,
    require,
    shows_figures,
)
from . import goal_audience, home_layout

MAX_ROLE_NAME = 60
# The server leaves cost, profit and bank figures out of what it sends to people who may not see them (visibility.py).
# test_hidden_figures.py proves it. Set to False, nobody gets a role that relies on it.
FIGURES_ARE_LEFT_OUT = True


def is_available(permissions: frozenset[Permission]) -> bool:
    """Whether a role with these permissions can be given already."""
    return FIGURES_ARE_LEFT_OUT or shows_figures(permissions)


def check_figures(permissions: frozenset[Permission]) -> None:
    if missing := out_of_reach(permissions):
        seeing, without = missing
        raise BookkeepingError(
            f'"{WORDS[seeing]}" is needed for: {_words(without)}. Give them that too, or take these away.'
        )
    if not is_available(permissions):
        raise BookkeepingError(
            "This can't be given yet: CARDLOT doesn't hide costs, profit and bank figures from anyone so far, and this "
            "person may not see them."
        )


def set_role(session: Session, actor: User, person: User, role: Role) -> User:
    """A ready-made role, without anything ticked on or off."""
    return set_access(session, actor, person, role=role)


def set_access(
    session: Session,
    actor: User,
    person: User,
    *,
    role: Role | None = None,
    business_role_id: int | None = None,
    added: Iterable[Permission] = (),
    removed: Iterable[Permission] = (),
) -> User:
    """Everything a person may do, in one go: a ready-made role or one of the business's own, then ``added`` and
    ``removed`` for them alone."""
    require(actor, "change roles", Permission.PEOPLE)
    one_at_a_time(session, actor, person)
    role, business_role = picked(session, role, business_role_id)
    base = base_of(role, business_role)
    more, less = _tickable(added) - base, _tickable(removed) & base
    if role == Role.APPROVER and person.last_day:
        raise BookkeepingError(f"This login ends after {person.last_day}. Take that date away first.")
    if role == Role.APPROVER and less:
        raise BookkeepingError("The approver can do everything. Give another role first, then take permissions away.")
    if role != Role.APPROVER:
        check_approver_stays(session, person)
    said_before, before = _said(person), permissions_of(person)
    after = (base | more) - less
    same_role = (person.role, person.business_role_id) == (role, business_role_id)
    if same_role and (known(person.permissions_added), known(person.permissions_removed)) == (more, less):
        return person
    _check_change(actor, person, before, after)
    person.role, person.business_role = role, business_role
    person.permissions_added, person.permissions_removed = _saved(more), _saved(less)
    session.flush()
    audit.log(session, actor, "user.role", "user", person.id, f"{person.username}: {said_before} -> {_said(person)}")
    return person


def picked(session: Session, role: Role | None, business_role_id: int | None) -> tuple[Role, BusinessRole | None]:
    """A ready-made role or one of the business's own, never both."""
    if (role is None) == (business_role_id is None):
        raise BookkeepingError("Pick one role.")
    if business_role_id is None:
        return role, None
    business_role = _load(session, business_role_id)
    return business_role.started_from, business_role


def base_of(role: Role, business_role: BusinessRole | None) -> frozenset[Permission]:
    """What a role allows, before anything is ticked for one person."""
    return known(business_role.permissions) if business_role else READY_MADE[role]


def check_approver_stays(session: Session, person: User) -> None:
    """Before ``person`` stops being an approver who can sign in: there has to be another one."""
    if person.role != Role.APPROVER or person.switched_off_at:
        return
    others = select(func.count()).where(
        User.role == Role.APPROVER, User.id != person.id, User.switched_off_at.is_(None)
    )
    if person.password_hash or person.desk_key:  # one with neither only works while sign-in is off
        others = others.where((User.password_hash != "") | User.desk_key.is_not(None))
    if not session.scalar(others):
        raise BookkeepingError("CARDLOT needs at least one approver, or nobody could post or lock the books.")


def business_roles(session: Session) -> list[BusinessRole]:
    return list(session.scalars(select(BusinessRole).order_by(BusinessRole.name)))


def save_role(
    session: Session,
    actor: User,
    *,
    name: str,
    started_from: Role,
    permissions: Iterable[Permission],
    role_id: int | None = None,
) -> BusinessRole:
    """A new role of the business's own, or a change to one, which counts at once for everybody who has it."""
    require(actor, "change roles", Permission.PEOPLE)
    one_at_a_time(session, actor)
    name = " ".join(name.split())
    if not name or len(name) > MAX_ROLE_NAME:
        raise BookkeepingError(f"Give the role a name of at most {MAX_ROLE_NAME} characters.")
    if started_from == Role.APPROVER:
        raise BookkeepingError("The approver can do everything, so start from another role.")
    taken = {each.name.casefold() for each in business_roles(session) if each.id != role_id}
    if name.casefold() in taken | {each.value for each in Role}:
        raise BookkeepingError(f'There is already a role called "{name}".')
    wanted = _tickable(permissions) | {Permission.OWN}
    row = _load(session, role_id) if role_id is not None else BusinessRole(permissions=sorted(wanted))
    check_may_give(actor, known(row.permissions) | wanted)
    check_figures(wanted)
    holders = _holders(session, row)
    before = {person.id: permissions_of(person) for person in holders}
    row.name, row.started_from, row.permissions = name, started_from, sorted(wanted)
    for person in holders:
        _check_change(actor, person, before[person.id], permissions_of(person))
        person.role = started_from
    session.add(row)
    session.flush()
    audit.log(session, actor, "role.save", "business_role", row.id, f"{name}: {_words(wanted) or 'nothing'}")
    return row


def delete_role(session: Session, actor: User, role_id: int) -> None:
    require(actor, "change roles", Permission.PEOPLE)
    one_at_a_time(session, actor)
    row = _load(session, role_id)
    if holders := _holders(session, row):
        names = ", ".join(person.display_name or person.username for person in holders)
        raise BookkeepingError(f'"{row.name}" is still the role of {names}. Give them another one first.')
    if invited := session.scalars(select(Invitation.name).where(Invitation.business_role_id == row.id)).all():
        raise BookkeepingError(f'"{row.name}" is in the invitation of {", ".join(invited)}. Cancel that first.')
    audit.log(session, actor, "role.delete", "business_role", row.id, row.name)
    home_layout.forget_role(session, actor, row)
    goal_audience.forget_role(session, actor, row)
    session.delete(row)
    session.flush()


def one_at_a_time(session: Session, *people: User) -> None:
    """Two approvers who take each other's role away at the same moment would leave none: the second one waits, and
    then sees what the first one did."""
    start_transaction(session)
    for person in people:
        session.refresh(person)
    require(people[0], "change roles", Permission.PEOPLE)


def _load(session: Session, role_id: int) -> BusinessRole:
    row = session.get(BusinessRole, role_id)
    if row is None:
        raise NotFound(f"There is no role number {role_id}.")
    return row


def _holders(session: Session, row: BusinessRole) -> Sequence[User]:
    if row.id is None:
        return []
    return session.scalars(select(User).where(User.business_role_id == row.id).order_by(User.id)).all()


def _tickable(permissions: Iterable[Permission]) -> frozenset[Permission]:
    """Not the two that aren't anyone's to give: what needs no sign-in, and one's own profile."""
    return frozenset(permissions) & frozenset(WORDS)


def _saved(permissions: frozenset[Permission]) -> list[str] | None:
    return sorted(permissions) or None


def _check_change(actor: User, person: User, before: frozenset[Permission], after: frozenset[Permission]) -> None:
    if person.id == actor.id:
        raise PermissionDenied("Nobody can change their own role or permissions. Ask another approver.")
    check_may_give(actor, before | after)
    check_figures(after)


def check_may_give(actor: User, permissions: frozenset[Permission]) -> None:
    if missing := beyond(permissions, permissions_of(actor)):
        raise PermissionDenied(f"You can't give or take away what you don't have yourself: {_words(missing)}.")


def _said(person: User) -> str:
    """Their role for History, such as "partner, also: export or download lists"."""
    said = f'"{person.business_role.name}"' if person.business_role else person.role.value
    if more := known(person.permissions_added):
        said += f", also: {_words(more)}"
    if less := known(person.permissions_removed):
        said += f", but not: {_words(less)}"
    return said


def _words(permissions: Iterable[Permission]) -> str:
    return "; ".join(WORDS[each] for each in Permission if each in permissions and each in WORDS)
