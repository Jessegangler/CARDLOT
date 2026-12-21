"""Notifications the server raises itself, shown under the bell. Today: news from the live bank feed (B7 A)."""

from __future__ import annotations

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import BankConnection, FeedLine, Notification, NotificationRead, User
from ..money import dollars

LATEST_SHOWN = 50
LINES_LISTED = 5


def new_bank_lines(session: Session, connection: BankConnection, lines: list[FeedLine]) -> None:
    """One notification per check, however many lines came in."""
    newest_first = sorted(lines, key=lambda line: line.line_date, reverse=True)
    if len(lines) == 1:
        title = f"New bank transaction: {dollars(lines[0].amount_cents)}"
    else:
        title = f"{len(lines)} new bank transactions"
    listed = [f"{dollars(line.amount_cents)} {line.description}" for line in newest_first[:LINES_LISTED]]
    if len(lines) > LINES_LISTED:
        listed.append(f"and {len(lines) - LINES_LISTED} more")
    body = f"{connection.account.name}: {'; '.join(listed)}"
    session.add(Notification(title=title, body=body, screen="reconcile", account_id=connection.account_id))


def bank_sign_in_needed(session: Session, connection: BankConnection) -> None:
    session.add(
        Notification(
            title=f"{connection.institution_name} needs you to sign in again",
            body="New bank transactions are not coming in until then. Open Bank accounts and click Sign in again.",
            screen="bank-accounts",
            account_id=connection.account_id,
        )
    )


def latest(session: Session, user: User) -> list[tuple[Notification, bool]]:
    """Newest first, each with whether this person has read it."""
    read_ids = set(session.scalars(select(NotificationRead.notification_id).where(NotificationRead.user_id == user.id)))
    shown = session.scalars(select(Notification).order_by(Notification.id.desc()).limit(LATEST_SHOWN))
    return [(notification, notification.id in read_ids) for notification in shown]


def mark(session: Session, user: User, notification_ids: list[int], read: bool) -> None:
    """Mark read or unread for this person only. Ids that do not exist are ignored."""
    known = set(session.scalars(select(Notification.id).where(Notification.id.in_(notification_ids))))
    session.execute(
        delete(NotificationRead).where(NotificationRead.user_id == user.id, NotificationRead.notification_id.in_(known))
    )
    if read:
        session.add_all(NotificationRead(notification_id=known_id, user_id=user.id) for known_id in known)
