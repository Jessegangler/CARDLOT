"""One email a day with the news a person hasn't read yet, and the hours they want no email (#364).

It only counts what is under their bell: "2 x A card sold on eBay". Like every email it has no amounts, cards, buyers or
anything read from eBay. With nothing new there is no email.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import datetime, time, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError
from ..models import AlertAddress, AlertEmail, AlertTimes, Notification, NotificationRead, User, as_utc
from . import alert_emails, auth, business, notifications
from .alert_emails import Mail

LAST_HOUR = 23
LONGEST_BACK = timedelta(days=7)
TRY_AGAIN = timedelta(hours=1)
TRY_FOR = timedelta(hours=3)  # a mail service can send one and still say it failed, so not all day
OTHER_NEWS = "Something else"
MAIL = """New in CARDLOT for {business}, and not read yet:

{news}

Read it under the bell: {address}

You choose when this email comes, or switch it off, under Settings, Notification settings.
"""


@dataclass(frozen=True)
class Times:
    """Hours of the day on the business's clock. No quiet hours when both are the same."""

    quiet_from: int = 21
    quiet_to: int = 8
    summary: bool = True
    summary_at: int = 8


def times(session: Session, user: User) -> Times:
    row = session.get(AlertTimes, user.id)
    usual = alert_emails.is_owner(session, user)
    if row is None:
        return Times(summary=usual)
    return Times(row.quiet_from, row.quiet_to, usual if row.summary is None else row.summary, row.summary_at)


def save_times(session: Session, user: User, new: Times, now: datetime) -> None:
    if not all(0 <= hour <= LAST_HOUR for hour in (new.quiet_from, new.quiet_to, new.summary_at)):
        raise BookkeepingError("Pick hours of the day, from midnight to 11 PM.")
    before = times(session, user)
    if new == before:
        return
    row = _row(session, user, now)
    row.quiet_from, row.quiet_to, row.summary_at = new.quiet_from, new.quiet_to, new.summary_at
    if new.summary != before.summary:
        row.summary = new.summary
        row.told_until = now  # not at once, with all that was skipped
    what = f"daily summary {'on' if new.summary else 'off'} at {new.summary_at}:00"
    audit.log(
        session, user, "user.alert_emails", "user", user.id, f"{what}; quiet {new.quiet_from}:00 to {new.quiet_to}:00"
    )
    session.flush()


def is_quiet(session: Session, user: User, now: datetime) -> bool:
    chosen = times(session, user)
    hour = us_time.local(business.clock(session), now).hour
    if chosen.quiet_from <= chosen.quiet_to:
        return chosen.quiet_from <= hour < chosen.quiet_to
    return hour >= chosen.quiet_from or hour < chosen.quiet_to


def take_due(session: Session, now: datetime, address: str) -> list[Mail]:
    """Everyone's summary whose hour has come today. One that couldn't be sent is tried again an hour later, for a few
    hours. Save, send them, and call ``sent`` for those that went out."""
    clock = business.clock(session)
    today = us_time.local(clock, now).date()
    mails = []
    for user in session.scalars(select(User).join(AlertAddress, AlertAddress.user_id == User.id)).all():
        chosen = times(session, user)
        if not chosen.summary or not alert_emails.confirmed_address(session, user) or auth.why_shut(session, user):
            continue
        row = _row(session, user, now)
        hour_today = us_time.at(clock, today, time(chosen.summary_at))
        if now < hour_today or as_utc(row.told_until) >= hour_today or not _may_try(row, hour_today, now):
            continue
        news = _news(session, user, as_utc(row.told_until), now)
        if not news:
            row.told_until = now
            continue
        row.tried_at = now
        count = sum(news.values())
        text = MAIL.format(
            business=business.known_as(session),
            news="\n".join(f"- {number} x {label}" for label, number in news.items()),
            address=address.rstrip("/"),
        )
        subject = f"CARDLOT: {count} new thing{'' if count == 1 else 's'} to read"
        mails.append(Mail(user.email, subject, text, summary_for=user.id))
    return mails


def _may_try(row: AlertTimes, hour_today: datetime, now: datetime) -> bool:
    """The first try of a day can be late, as when CARDLOT was off."""
    if row.tried_at is None or as_utc(row.tried_at) < hour_today:
        return True
    return as_utc(row.tried_at) <= now - TRY_AGAIN and now <= hour_today + TRY_FOR


def sent(session: Session, mail: Mail, now: datetime) -> None:
    session.get(AlertTimes, mail.summary_for).told_until = now


def _row(session: Session, user: User, now: datetime) -> AlertTimes:
    """Made the first time it is needed, so the first summary has nothing from before."""
    row = session.get(AlertTimes, user.id)
    if row is None:
        usual = Times()
        row = AlertTimes(
            user_id=user.id,
            quiet_from=usual.quiet_from,
            quiet_to=usual.quiet_to,
            summary_at=usual.summary_at,
            told_until=now,
        )
        session.add(row)
        session.flush()
    return row


def _news(session: Session, user: User, since: datetime, now: datetime) -> dict[str, int]:
    """How many of each kind, the kinds in the order of Settings. Without what went out as an urgent email, or is about
    to: what waited for the night goes out in the same minute."""
    read = select(NotificationRead.notification_id).where(NotificationRead.user_id == user.id)
    found = session.scalars(
        select(Notification).where(
            Notification.created_at > max(since, now - LONGEST_BACK),
            Notification.created_at <= now,
            Notification.for_username.in_(("", user.username)),
            Notification.id.not_in(read),
        )
    )
    emailed = {
        (row.notification_id, row.noticed_at)
        for row in session.scalars(
            select(AlertEmail).where(
                AlertEmail.user_id == user.id,
                or_(AlertEmail.sent_at.is_not(None), AlertEmail.tries < alert_emails.MOST_TRIES),
            )
        )
    }
    hidden = notifications.hidden_kinds(session, user)
    counted = Counter(
        notice.kind
        for notice in found
        if notice.kind not in hidden
        and notifications.may_see(user, notice.kind)
        and (notice.id, notice.created_at) not in emailed
    )
    in_order = [*notifications.KINDS, *(kind for kind in counted if kind not in notifications.KINDS)]
    news: Counter[str] = Counter()
    for kind in in_order:
        if counted[kind]:
            news[notifications.KINDS.get(kind, OTHER_NEWS)] += counted[kind]
    return dict(news)
