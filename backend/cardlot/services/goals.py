"""Goals for the Performance tab: every month, quarter or year (#262), shared by the partners. The progress is
worked out from the sales on the screen. Monthly goals keep their own table, as before."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..models import GoalMetric, GoalPeriod, MonthlyGoal, PeriodGoal, User
from .ledger import require_writer


def goals_for(session: Session, period: GoalPeriod) -> dict[GoalMetric, int]:
    if period == GoalPeriod.MONTH:
        return {goal.metric: goal.target for goal in session.scalars(select(MonthlyGoal))}
    rows = session.scalars(select(PeriodGoal).where(PeriodGoal.period == period))
    return {goal.metric: goal.target for goal in rows}


def set_goals(session: Session, user: User, period: GoalPeriod, targets: dict[GoalMetric, int | None]) -> None:
    """Set the goals given; None takes one away. Each change is in the audit log with its period."""
    require_writer(user, "set goals")
    for metric, target in targets.items():
        if period == GoalPeriod.MONTH:
            goal = session.get(MonthlyGoal, metric)
        else:
            goal = session.get(PeriodGoal, (period, metric))
        old = goal.target if goal else None
        if target == old:
            continue
        if target is None:
            session.delete(goal)
        elif goal:
            goal.target = target
        elif period == GoalPeriod.MONTH:
            session.add(MonthlyGoal(metric=metric, target=target))
        else:
            session.add(PeriodGoal(period=period, metric=metric, target=target))
        entity = metric.value if period == GoalPeriod.MONTH else f"{period.value} {metric.value}"
        audit.log(session, user, "goal.set", "goal", entity, f"{period.value}: {old or 'none'} -> {target or 'none'}")
    session.flush()
