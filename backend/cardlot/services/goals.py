"""Monthly goals for the Performance tab. The progress is worked out from the sales on the screen."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..models import GoalMetric, MonthlyGoal, User
from .ledger import require_writer


def monthly_goals(session: Session) -> dict[GoalMetric, int]:
    return {goal.metric: goal.target for goal in session.scalars(select(MonthlyGoal))}


def set_monthly_goals(session: Session, user: User, targets: dict[GoalMetric, int | None]) -> None:
    """Set the goals given; None takes one away."""
    require_writer(user, "set goals")
    for metric, target in targets.items():
        goal = session.get(MonthlyGoal, metric)
        old = goal.target if goal else None
        if target == old:
            continue
        if target is None:
            session.delete(goal)
        elif goal:
            goal.target = target
        else:
            session.add(MonthlyGoal(metric=metric, target=target))
        audit.log(session, user, "goal.set", "goal", metric.value, f"{old or 'none'} -> {target or 'none'}")
    session.flush()
