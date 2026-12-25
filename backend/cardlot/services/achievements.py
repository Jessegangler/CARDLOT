"""Achievements (#202, part 5): a partner reaches a number of one kind of step in a day, week or month, such as
Jesse reconciling 20 bank lines in a day, and everyone hears it once for that period.

Only steps where one History row is one thing can be counted (``STEPS``): ``cards.import`` stands for many cards, so
it isn't offered. Each partner's own steps count; what the app did by itself doesn't, and neither does a reconciled
bank line that has been unmatched since. The list starts empty: the partners choose what to add.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Achievement, AchievementReached, AuditLog, FeedLine, FeedLineStatus, Notification, User, utcnow
from ..permissions import Permission, require
from .notifications import ACHIEVEMENTS

# The steps that can be counted, with the words the form shows. One History row is one thing for each.
STEPS = {
    "feed.reconcile": "bank lines reconciled",
    "entry.post": "entries posted",
    "entry.draft": "entries drafted",
    "card.list_ebay": "cards listed on eBay",
    "card.edit": "cards changed",
    "card.photo": "card photos added",
    "whatnot.results_saved": "Whatnot shows finished",
    "card_show.close": "card shows closed",
}
PERIODS = ("day", "week", "month")


def period_of(per: str, day: date) -> tuple[str, date, date]:
    """The period's key and its first and last day."""
    if per == "day":
        return day.isoformat(), day, day
    if per == "week":
        year, week, _ = day.isocalendar()
        first = day - timedelta(days=day.weekday())
        return f"{year}-W{week:02d}", first, first + timedelta(days=6)
    first = day.replace(day=1)
    after = (first + timedelta(days=32)).replace(day=1)
    return day.strftime("%Y-%m"), first, after - timedelta(days=1)


def achievements(session: Session) -> list[Achievement]:
    query = select(Achievement).where(Achievement.deleted_at.is_(None)).order_by(Achievement.id)
    return list(session.scalars(query))


def add(session: Session, user: User, name: str, step: str, target: int, per: str) -> Achievement:
    require(user, "add achievements", Permission.TEAM)
    if not name.strip():
        raise BookkeepingError("Give the achievement a name.")
    if step not in STEPS:
        raise BookkeepingError("Pick one of the steps History counts one by one.")
    if per not in PERIODS:
        raise BookkeepingError("Count it per day, week or month.")
    if not 1 <= target <= 10000:
        raise BookkeepingError("The number is from 1 to 10,000.")
    found = Achievement(name=name.strip(), step=step, target=target, per=per, created_by_id=user.id)
    session.add(found)
    session.flush()
    audit.log(
        session, user, "achievement.add", "achievement", found.id, f"{found.name}: {target} {STEPS[step]} a {per}"
    )
    return found


def remove(session: Session, user: User, achievement_id: int) -> None:
    require(user, "remove achievements", Permission.TEAM)
    found = session.get(Achievement, achievement_id)
    if found is None or found.deleted_at is not None:
        raise NotFound(f"There is no achievement number {achievement_id}.")
    found.deleted_at = utcnow()
    audit.log(session, user, "achievement.remove", "achievement", found.id, found.name)
    session.flush()


def _undone(session: Session, row: AuditLog) -> bool:
    """A step History can tell was undone since."""
    if row.action == "feed.reconcile" and row.object_id.isdigit():
        line = session.get(FeedLine, int(row.object_id))
        return line is None or line.status != FeedLineStatus.RECONCILED
    return False


def count(session: Session, achievement: Achievement, user_id: int, first: date, last: date) -> int:
    start = datetime.combine(first, time.min, tzinfo=UTC)
    end = datetime.combine(last + timedelta(days=1), time.min, tzinfo=UTC)
    rows = session.scalars(
        select(AuditLog).where(
            AuditLog.action == achievement.step,
            AuditLog.user_id == user_id,
            AuditLog.at >= start,
            AuditLog.at < end,
        )
    )
    return sum(not _undone(session, row) for row in rows)


@dataclass(frozen=True)
class Progress:
    achievement_id: int
    name: str
    username: str
    done: int
    target: int
    period: str


def progress(session: Session, today: date) -> list[Progress]:
    """Each partner's count toward each achievement in the period that includes ``today``."""
    users = list(session.scalars(select(User).order_by(User.username)))
    found = []
    for each in achievements(session):
        key, first, last = period_of(each.per, today)
        for user in users:
            done = count(session, each, user.id, first, last)
            if done:
                found.append(Progress(each.id, each.name, user.username, done, each.target, key))
    return found


def announce(session: Session, today: date) -> int:
    """Says once per period, in the bell and History, who reached what. Gives back how many were new."""
    new = 0
    for each in progress(session, today):
        if each.done < each.target:
            continue
        user = session.scalar(select(User).where(User.username == each.username))
        already = session.scalar(
            select(func.count()).where(
                AchievementReached.achievement_id == each.achievement_id,
                AchievementReached.user_id == user.id,
                AchievementReached.period == each.period,
            )
        )
        if already:
            continue
        session.add(AchievementReached(achievement_id=each.achievement_id, user_id=user.id, period=each.period))
        title = f"{each.username} reached {each.name}: {each.done} {STEPS[_step(session, each)]}"
        session.add(Notification(title=title, screen="sabo", kind=ACHIEVEMENTS))
        audit.log(session, None, "achievement.reached", "achievement", each.achievement_id, title)
        new += 1
    session.flush()
    return new


def _step(session: Session, each: Progress) -> str:
    return session.get(Achievement, each.achievement_id).step
