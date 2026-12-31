"""Who sees each goal (#516): everyone who may see profit, or only the roles picked for it.

A goal that isn't for someone is left out of what the server sends them: its target, what it was before, and its lines
in History. The screens then have nothing to show in Performance, on Home or in a recap. Who may change goals always
sees all of them, or they couldn't. This only hides: goals need SEE_COST, whatever is picked here (permissions.py).
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import BusinessChoice, BusinessRole, GoalMetric, GoalPeriod, Role, User
from ..permissions import READY_MADE, Permission, known, may, permissions_of, require
from . import business_choices
from .home_layout import role_key_of, role_name

# Saved as {"month": {"profit": ["accountant", "3"]}}: the ready-made roles, or the number of one of the business's own.
# A goal that isn't in it is for everyone.
GOAL_AUDIENCES = "goal_audiences"


@dataclass(frozen=True)
class RoleToPick:
    key: str
    own_name: str | None  # of a role the business made itself


def audiences(session: Session, period: GoalPeriod) -> dict[GoalMetric, list[str]]:
    """The roles that see each goal, for the goals that aren't for everyone."""
    return {GoalMetric(metric): keys for metric, keys in _saved(session).get(period.value, {}).items()}


def hidden_from(session: Session, user: User, period: GoalPeriod) -> set[GoalMetric]:
    if may(user, Permission.GOALS):
        return set()
    role = role_key_of(user)
    return {metric for metric, keys in audiences(session, period).items() if role not in keys}


def set_audience(
    session: Session, user: User, period: GoalPeriod, metric: GoalMetric, role_keys: list[str] | None
) -> None:
    """None: everyone who may see profit. An empty list: only who may change goals."""
    require(user, "choose who sees a goal", Permission.GOALS)
    names = [role_name(session, key) for key in role_keys or []]
    saved = _saved(session)
    of_period = {key: keys for key, keys in saved.get(period.value, {}).items() if key != metric.value}
    said = "everyone who may see profit"
    if role_keys is not None:
        of_period[metric.value] = sorted(set(role_keys))
        said = ", ".join(names) or "only who may change goals"
    said = f"audience of the goal for {metric.value.replace('_', ' ')} each {period.value}: {said}"
    business_choices.save(session, user, GOAL_AUDIENCES, saved | {period.value: of_period}, said)


def roles_to_pick(session: Session) -> list[RoleToPick]:
    """The roles it makes a difference for: with someone in it, or by itself, who sees profit but can't change goals."""
    people = session.scalars(select(User).where(User.switched_off_at.is_(None)))
    held = {role_key_of(person) for person in people if _is_for_them(permissions_of(person))}
    ready_made = [RoleToPick(role.value, None) for role in Role if role in held or _is_for_them(READY_MADE[role])]
    own = session.scalars(select(BusinessRole).order_by(BusinessRole.name))
    return ready_made + [
        RoleToPick(str(role.id), role.name)
        for role in own
        if str(role.id) in held or _is_for_them(known(role.permissions))
    ]


def forget_role(session: Session, actor: User, role: BusinessRole) -> None:
    """Before a role is deleted: a later one can get its number, and would see its goals."""
    key = str(role.id)
    saved = _saved(session)
    if any(key in keys for goals in saved.values() for keys in goals.values()):
        left = {
            period: {metric: [each for each in keys if each != key] for metric, keys in goals.items()}
            for period, goals in saved.items()
        }
        business_choices.save(session, actor, GOAL_AUDIENCES, left, f'audience of goals: no longer "{role.name}"')


def _is_for_them(permissions: frozenset[Permission]) -> bool:
    return Permission.SEE_COST in permissions and Permission.GOALS not in permissions


def _saved(session: Session) -> dict[str, dict[str, list[str]]]:
    row = session.get(BusinessChoice, GOAL_AUDIENCES)
    return row.value if row else {}
