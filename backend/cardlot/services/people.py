"""Everyone with a login (#581): who they are, switching one off and on, and handing CARDLOT over to another owner.

A person is never deleted, because what they did stays under their name. The owner is the approver role, and there is
always at least one who can sign in (roles.check_approver_stays).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import AuditLog, Role, User
from ..permissions import permissions_of
from . import auth, business, roles, todos

SIGN_INS = ("user.sign_in", "user.auto_sign_in")
# What the owner who hands over becomes. The new owner can change it.
AFTER_HANDING_OVER = Role.PARTNER
HANDED_OVER_SUBJECT = "CARDLOT has a new owner"
HANDED_OVER_MAIL = """{before} handed CARDLOT over to {after}.

{after} is now the approver and can do everything. {before} is now a {role}.

Is this a surprise? Then talk to each other right away, and change your password.
"""


@dataclass(frozen=True)
class Person:
    user: User
    last_sign_in_at: datetime | None
    open_todos: int


def everyone(session: Session) -> list[Person]:
    last_sign_in = dict(
        session.execute(
            select(AuditLog.user_id, func.max(AuditLog.at))
            .where(AuditLog.action.in_(SIGN_INS))
            .group_by(AuditLog.user_id)
        ).all()
    )
    open_todos = todos.open_by_username(session)
    return [
        Person(user, last_sign_in.get(user.id), len(open_todos.get(user.username, [])))
        for user in session.scalars(select(User).order_by(User.username))
    ]


def load(session: Session, user_id: int) -> User:
    person = session.get(User, user_id)
    if person is None:
        raise NotFound("This person has no login here any more. Nothing was changed. Load this page again.")
    return person


def switch_off(session: Session, actor: User, person: User, todos_to: User | None = None) -> None:
    """Out everywhere on their next click. ``todos_to`` takes over their open to-dos."""
    roles.one_at_a_time(session, actor, person)
    if person.id == actor.id:
        raise PermissionDenied(
            "Nobody can switch off their own login. Ask another approver, or hand CARDLOT over first."
        )
    if person.switched_off_at:
        return
    roles.check_may_give(actor, permissions_of(person))
    roles.check_approver_stays(session, person)
    if todos_to is not None:
        _check_is_on(todos_to)
        if todos_to.id == person.id:
            raise BookkeepingError("Pick someone else for their to-dos.")
        todos.hand_on(session, actor, person, todos_to)
    person.switched_off_at = datetime.now(UTC)
    auth.shut_out(session, person)
    session.flush()
    audit.log(session, actor, "user.switch_off", "user", person.id, person.username)


def switch_on(session: Session, actor: User, person: User) -> None:
    """With the role and the password from before."""
    roles.one_at_a_time(session, actor, person)
    if person.switched_off_at is None:
        return
    roles.check_may_give(actor, permissions_of(person))
    person.switched_off_at = None
    session.flush()
    audit.log(session, actor, "user.switch_on", "user", person.id, person.username)


def set_last_day(session: Session, actor: User, person: User, last_day: date | None) -> None:
    """The login stops by itself after ``last_day``, or goes on with None."""
    roles.one_at_a_time(session, actor, person)
    if person.id == actor.id:
        raise PermissionDenied("Nobody can change how long their own login works.")
    roles.check_may_give(actor, permissions_of(person))
    check_last_day(session, last_day, person.role)
    if last_day == person.last_day:
        return
    person.last_day = last_day
    session.flush()
    said = f"{person.username}: {last_day or 'no last day'}"
    audit.log(session, actor, "user.last_day", "user", person.id, said)


def check_last_day(session: Session, last_day: date | None, role: Role) -> None:
    if last_day is None:
        return
    if role == Role.APPROVER:
        raise BookkeepingError("The login of an approver can't end by itself, or nobody could post or lock the books.")
    if last_day < business.today(session):
        raise BookkeepingError("Pick a last day that isn't over yet. Switch the login off to stop it now.")


def hand_over(session: Session, actor: User, person: User) -> None:
    """``person`` becomes the owner, and ``actor`` stops being one. The only way to change one's own role."""
    roles.one_at_a_time(session, actor, person)
    if actor.role != Role.APPROVER:
        raise PermissionDenied("Only an approver can hand CARDLOT over.")
    if person.id == actor.id:
        raise BookkeepingError("Pick someone else to hand CARDLOT over to.")
    _check_is_on(person)
    roles.set_role(session, actor, person, Role.APPROVER)
    roles.check_approver_stays(session, actor)
    actor.role, actor.business_role = AFTER_HANDING_OVER, None
    actor.permissions_added = actor.permissions_removed = None
    session.flush()
    said = f"{person.username}; {actor.username} is now a {AFTER_HANDING_OVER.value}"
    audit.log(session, actor, "user.hand_over", "user", person.id, said)


def handed_over_text(before: User, after: User) -> str:
    return HANDED_OVER_MAIL.format(before=_name(before), after=_name(after), role=AFTER_HANDING_OVER.value)


def _name(person: User) -> str:
    return person.display_name or person.username


def _check_is_on(person: User) -> None:
    if person.switched_off_at:
        raise BookkeepingError(f"The login of {_name(person)} is switched off.")
