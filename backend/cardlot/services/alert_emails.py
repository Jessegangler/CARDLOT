"""An email right away for the few things that can't wait until someone opens CARDLOT (#364). Everybody chooses for
themselves, in Settings › Notifications.

It follows the bell: whoever may not see a notice, or has read it, gets no email about it. A mailbox isn't CARDLOT, so
an email only says what kind of thing happened: no amounts, cards, buyers or anything read from eBay.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import (
    AlertAddress,
    AlertChoice,
    AlertEmail,
    BankConnection,
    Notification,
    NotificationRead,
    Owner,
    Role,
    User,
    as_utc,
)
from . import auth, business, notifications

# What the email says about each kind: its subject, and what to do.
URGENT = {
    notifications.EBAY_SOLD_TWICE: ("A card sold twice", "Cancel one of the two sales today."),
    notifications.EBAY_LISTING_NOT_ENDED: (
        "CARDLOT can't end listings on eBay",
        "Until it can, a card that sold elsewhere could sell there too.",
    ),
    notifications.EBAY_NOT_RECEIVED: ("An eBay order never arrived", "Look at what the buyer asks for, and by when."),
    notifications.EBAY_ACCOUNT_CLOSED: ("The eBay account was closed", "Your cards are not for sale there any more."),
    notifications.BANK_FEED_STOPPED: ("The bank feed stopped", "New bank transactions are not coming in."),
    notifications.BACKUP_FAILED: ("A backup failed", "Look under Settings, Backups whether a newer one worked."),
}
# These last until someone acts, and can be said again meanwhile. One email a day is enough.
LASTING = (notifications.EBAY_LISTING_NOT_ENDED, notifications.BANK_FEED_STOPPED, notifications.BACKUP_FAILED)
WAIT = timedelta(minutes=5)  # what fixes itself by then sends nothing
ALSO_AT_NIGHT = (notifications.EBAY_SOLD_TWICE,)
TOO_OLD = timedelta(days=1)  # after that the bell is enough
MOST_A_DAY = 20
MOST_TRIES = 6
FIRST_RETRY = timedelta(minutes=5)  # then twice as long each time

CODE_WORKS_FOR = timedelta(hours=1)
MOST_CODES = 3  # in that time, so nobody's mailbox is flooded
MOST_WRONG = 5
CODE_SUBJECT = "Your CARDLOT code"
CODE_MAIL = """Type this code in CARDLOT, under Settings, Notification settings, to get emails at this address:

{code}

It works for an hour. Wasn't it you? Then do nothing.
"""
MAIL = """{business} needs you in CARDLOT:

{news}

The details are under the bell: {address}

You choose which of these emails you get under Settings, Notification settings.
"""


@dataclass(frozen=True)
class Mail:
    to: str
    subject: str
    text: str
    row_ids: tuple[int, ...] = ()  # of the urgent news in it
    summary_for: int | None = None  # whose daily summary it is (daily_summary.py)


# Whose mailbox it is


def confirmed_address(session: Session, user: User) -> str:
    """Their own address, once they typed the code that was sent there. Empty again when they change it."""
    row = session.get(AlertAddress, user.id)
    return user.email if row is not None and user.email and row.email == user.email else ""


def new_code(session: Session, user: User, now: datetime) -> str:
    if not user.email:
        raise BookkeepingError("Save your email address under Settings › Account first.")
    row = session.get(AlertAddress, user.id)
    if row is None:
        row = AlertAddress(user_id=user.id)
        session.add(row)
    if row.codes_since is None or as_utc(row.codes_since) < now - CODE_WORKS_FOR:
        row.codes_since, row.codes_sent = now, 0
    if row.codes_sent >= MOST_CODES:
        raise BookkeepingError("We sent several codes already. Look in your spam folder, or try again in an hour.")
    code = f"{secrets.randbelow(10**6):06}"
    row.codes_sent, row.wrong_tries = row.codes_sent + 1, 0
    row.code_email, row.code_hash, row.code_made_at = user.email, _hash(code), now
    return code


def confirm(session: Session, user: User, code: str, now: datetime) -> bool:
    """Whether it was the right code. Save either way: a wrong one counts."""
    row = session.get(AlertAddress, user.id)
    if (
        row is None
        or not row.code_hash
        or row.code_email != user.email
        or as_utc(row.code_made_at) < now - CODE_WORKS_FOR
        or row.wrong_tries >= MOST_WRONG
    ):
        raise BookkeepingError("This code doesn't work any more. Ask for a new one.")
    if not secrets.compare_digest(row.code_hash, _hash("".join(code.split()))):
        row.wrong_tries += 1
        return False
    row.email, row.confirmed_at, row.code_hash = user.email, now, ""
    audit.log(session, user, "user.alert_address", "user", user.id)
    return True


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


# What they want


def choices(session: Session, user: User) -> dict[str, bool]:
    """Each urgent kind this person may see, and whether they want an email. Owners do until they say no, here or
    under the bell."""
    saved = {row.kind: row.wanted for row in _saved(session, user)}
    owns, hidden = is_owner(session, user), notifications.hidden_kinds(session, user)
    return {kind: saved.get(kind, owns and kind not in hidden) for kind in URGENT if notifications.may_see(user, kind)}


def choose(session: Session, user: User, wanted_by_kind: dict[str, bool], now: datetime) -> None:
    before = choices(session, user)
    for kind in wanted_by_kind:
        if kind not in before:
            raise BookkeepingError("There is no email for this kind of news.")
    for kind, wanted in wanted_by_kind.items():
        if before[kind] == wanted:
            continue
        row = session.get(AlertChoice, (user.id, kind))
        if row is None:
            row = AlertChoice(user_id=user.id, kind=kind)
            session.add(row)
        row.wanted, row.since = wanted, now
        what = f"{notifications.KINDS[kind]}: {'on' if wanted else 'off'}"
        audit.log(session, user, "user.alert_emails", "user", user.id, what)
    session.flush()


def _saved(session: Session, user: User) -> list[AlertChoice]:
    return list(session.scalars(select(AlertChoice).where(AlertChoice.user_id == user.id)))


def is_owner(session: Session, user: User) -> bool:
    owns = select(Owner.id).where(Owner.user_id == user.id)
    return user.role == Role.APPROVER or session.scalars(owns).first() is not None


# What to send


def take_due(session: Session, now: datetime, address: str) -> list[Mail]:
    """One email for everyone who has news, with all of it. Each is written down before it is sent, so a crash never
    sends it over and over. Save, send them, and then call ``sent`` for those that went out."""
    mails = []
    from .daily_summary import is_quiet  # imported here: it needs this module

    for row, user in session.execute(select(AlertAddress, User).join(User, User.id == AlertAddress.user_id)).all():
        if not confirmed_address(session, user) or auth.why_shut(session, user):
            continue
        if _sent_today(session, user, now) >= MOST_A_DAY:
            continue
        news = _news(session, row, user, now)
        if news and is_quiet(session, user, now):
            news = [notice for notice in news if notice.kind in ALSO_AT_NIGHT]
        rows = [_write_down(session, user, notice, now) for notice in news]
        if rows:
            session.flush()
            kinds = list(dict.fromkeys(each.kind for each in rows))
            mails.append(_mail(session, user.email, kinds, address, tuple(each.id for each in rows)))
    return mails


def sent(session: Session, mail: Mail, now: datetime) -> None:
    for row in session.scalars(select(AlertEmail).where(AlertEmail.id.in_(mail.row_ids))):
        row.sent_at = now


def _news(session: Session, row: AlertAddress, user: User, now: datetime) -> list[Notification]:
    since = {choice.kind: as_utc(choice.since) for choice in _saved(session, user)}
    wanted = [kind for kind, yes in choices(session, user).items() if yes and not _said_today(session, user, kind, now)]
    read = select(NotificationRead.notification_id).where(NotificationRead.user_id == user.id)
    found = session.scalars(
        select(Notification)
        .where(
            Notification.kind.in_(wanted),
            Notification.created_at > max(now - TOO_OLD, as_utc(row.confirmed_at)),
            Notification.created_at <= now - WAIT,
            Notification.for_username.in_(("", user.username)),
            Notification.id.not_in(read),
        )
        .order_by(Notification.id)
    )
    return [
        notice
        for notice in found
        if (notice.kind not in since or as_utc(notice.created_at) > since[notice.kind])
        and not _is_over(session, notice)
        and _may_try(session, user, notice, now)
    ]


def _is_over(session: Session, notice: Notification) -> bool:
    """A feed that works again keeps its notice. The notice about eBay goes away by itself."""
    if notice.kind != notifications.BANK_FEED_STOPPED:
        return False
    stopped = select(BankConnection.id).where(
        BankConnection.account_id == notice.account_id, BankConnection.warned_at.is_not(None)
    )
    return session.scalars(stopped).first() is None


def _written_down(session: Session, user: User, notice: Notification) -> AlertEmail | None:
    # The day too: a deleted notice's number can be given out again.
    return session.scalars(
        select(AlertEmail).where(
            AlertEmail.user_id == user.id,
            AlertEmail.notification_id == notice.id,
            AlertEmail.noticed_at == notice.created_at,
        )
    ).first()


def _may_try(session: Session, user: User, notice: Notification, now: datetime) -> bool:
    row = _written_down(session, user, notice)
    return row is None or (row.sent_at is None and row.tries < MOST_TRIES and as_utc(row.next_try_at) <= now)


def _write_down(session: Session, user: User, notice: Notification, now: datetime) -> AlertEmail:
    row = _written_down(session, user, notice)
    if row is None:
        row = AlertEmail(
            user_id=user.id, kind=notice.kind, notification_id=notice.id, noticed_at=notice.created_at, tries=0
        )
        session.add(row)
    row.next_try_at = now + FIRST_RETRY * 2**row.tries
    row.tries += 1
    return row


def _sent_today(session: Session, user: User, now: datetime) -> int:
    """Emails, not pieces of news: those of one email have the same time."""
    times = select(func.count(AlertEmail.sent_at.distinct()))
    return session.scalar(times.where(AlertEmail.user_id == user.id, AlertEmail.sent_at > now - timedelta(days=1)))


def _said_today(session: Session, user: User, kind: str, now: datetime) -> bool:
    if kind not in LASTING:
        return False
    said = select(AlertEmail.id).where(
        AlertEmail.user_id == user.id, AlertEmail.kind == kind, AlertEmail.sent_at > now - timedelta(days=1)
    )
    return session.scalars(said).first() is not None


def _mail(session: Session, to: str, kinds: list[str], address: str, row_ids: tuple[int, ...]) -> Mail:
    subject = URGENT[kinds[0]][0] if len(kinds) == 1 else f"{len(kinds)} things need you"
    news = "\n".join(f"- {what}. {do}" for what, do in (URGENT[kind] for kind in kinds))
    text = MAIL.format(business=business.known_as(session), news=news, address=address.rstrip("/"))
    return Mail(to, f"CARDLOT: {subject}", text, row_ids)
