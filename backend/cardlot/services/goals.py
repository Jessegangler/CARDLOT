"""Goals for the Performance tab: every month, quarter or year (#262), shared by the partners. The progress is
worked out from the sales on the screen. Monthly goals keep their own table, as before."""

from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..models import GoalMetric, GoalPeriod, GoalTarget, MonthlyGoal, PeriodGoal, User
from ..permissions import Permission, require
from . import business, goal_audience


def goals_for(session: Session, period: GoalPeriod) -> dict[GoalMetric, int]:
    if period == GoalPeriod.MONTH:
        return {goal.metric: goal.target for goal in session.scalars(select(MonthlyGoal))}
    rows = session.scalars(select(PeriodGoal).where(PeriodGoal.period == period))
    return {goal.metric: goal.target for goal in rows}


def goals_seen_by(session: Session, user: User, period: GoalPeriod) -> dict[GoalMetric, int]:
    hidden = goal_audience.hidden_from(session, user, period)
    return {metric: target for metric, target in goals_for(session, period).items() if metric not in hidden}


def targets_seen_by(session: Session, user: User, period: GoalPeriod) -> list[GoalTarget]:
    hidden = goal_audience.hidden_from(session, user, period)
    return [row for row in targets(session, period) if row.metric not in hidden]


def names_hidden_from(session: Session, user: User) -> frozenset[str]:
    """The goals this person doesn't see, as the audit log names them."""
    return frozenset(
        _name_in_log(period, metric)
        for period in GoalPeriod
        for metric in goal_audience.hidden_from(session, user, period)
    )


def _name_in_log(period: GoalPeriod, metric: GoalMetric) -> str:
    return metric.value if period == GoalPeriod.MONTH else f"{period.value} {metric.value}"


def period_start(period: GoalPeriod, day: date) -> date:
    """The first day of the calendar month, quarter or year ``day`` is in, as the Goals page counts them."""
    months = {GoalPeriod.MONTH: 1, GoalPeriod.QUARTER: 3, GoalPeriod.YEAR: 12}[period]
    return date(day.year, day.month - (day.month - 1) % months, 1)


def targets(session: Session, period: GoalPeriod) -> list[GoalTarget]:
    """Every target saved for this kind of period, oldest first."""
    rows = select(GoalTarget).where(GoalTarget.period == period).order_by(GoalTarget.starts, GoalTarget.metric)
    return list(session.scalars(rows))


def remember_current(session: Session) -> None:
    """For books from before ``GoalTarget``: today's goals count from the period we are in, and nothing earlier."""
    today = business.today(session)
    for period in GoalPeriod:
        for metric, target in goals_for(session, period).items():
            session.merge(GoalTarget(period=period, metric=metric, starts=period_start(period, today), target=target))


def set_goals(session: Session, user: User, period: GoalPeriod, targets: dict[GoalMetric, int | None]) -> None:
    """Set the goals given; None takes one away. Each change is in the audit log with its period."""
    require(user, "set goals", Permission.GOALS)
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
        starts = period_start(period, business.today(session))
        session.merge(GoalTarget(period=period, metric=metric, starts=starts, target=target))
        said = f"{period.value}: {old or 'none'} -> {target or 'none'}"
        audit.log(session, user, "goal.set", "goal", _name_in_log(period, metric), said)
    session.flush()
