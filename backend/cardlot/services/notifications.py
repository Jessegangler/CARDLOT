"""Notifications the server raises itself, shown under the bell. Today: news from the live bank feed (B7 A),
and backups that fail."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Select, delete, or_, select, update
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..errors import BookkeepingError
from ..models import BankConnection, FeedLine, Notification, NotificationRead, NotificationSetting, User
from ..money import dollars
from ..permissions import Permission, may, permissions_of, shows_figures

LATEST_SHOWN = 50
LINES_LISTED = 5
MOST_SERIALS = 10

BANK_LINES = "bank_lines"
BANK_FEED_STOPPED = "bank_feed_stopped"
BACKUP_FAILED = "backup_failed"
LOW_VALUE_COUNT = "low_value_count"
SHOW_ENTRIES = "show_entries"
ACHIEVEMENTS = "achievements"
CALENDAR_REMINDER = "calendar_reminder"
STICKY_NOTE = "sticky_note"
TODO_OVERDUE = "todo_overdue"
SHOW_JOB = "show_job"
SHOW_MONEY = "show_money"
SHOW_DRIVE = "show_drive"
PAPER_EXPIRES = "paper_expires"
EBAY_LISTING_NOT_ENDED = "ebay_listing_not_ended"
EBAY_SOLD = "ebay_sold"
EBAY_SOLD_TWICE = "ebay_sold_twice"
EBAY_AUCTION_UNSOLD = "ebay_auction_unsold"
EBAY_PAYOUT = "ebay_payout"
EBAY_NOT_RECEIVED = "ebay_not_received"
EBAY_ACCOUNT_CLOSED = "ebay_account_closed"
CONNECTION_BROKE = "connection_broke"
BANK_FILE_DUE = "bank_file_due"
BELOW_LOWEST_ASKED = "below_lowest_asked"
BELOW_LOWEST_ANSWERED = "below_lowest_answered"
# Each kind of news, with the words Settings › Notifications shows for it, in that order.
KINDS = {
    BANK_LINES: "New bank transactions to match",
    BANK_FEED_STOPPED: "The bank feed stopped",
    BACKUP_FAILED: "A backup failed",
    LOW_VALUE_COUNT: "More low-value cards sold than the pile had",
    SHOW_ENTRIES: "A card show waits for your OK",
    ACHIEVEMENTS: "A partner reached an achievement",
    CALENDAR_REMINDER: "Calendar reminders",
    STICKY_NOTE: "A sticky note for you",
    TODO_OVERDUE: "A to-do went overdue",
    SHOW_JOB: "A card show job for you",
    SHOW_MONEY: "Money from a card show never came",
    SHOW_DRIVE: "Log the drive to a card show",
    PAPER_EXPIRES: "A company paper runs out, or its renewal wasn't paid yet",
    EBAY_LISTING_NOT_ENDED: "CARDLOT can't end eBay listings",
    EBAY_SOLD: "A card sold on eBay",
    EBAY_SOLD_TWICE: "A card sold twice",
    EBAY_AUCTION_UNSOLD: "An eBay auction ended without a buyer",
    EBAY_PAYOUT: "An eBay payout came in",
    EBAY_NOT_RECEIVED: "An eBay buyer says a card never arrived",
    EBAY_ACCOUNT_CLOSED: "Your eBay account was closed",
    CONNECTION_BROKE: "The connection to Whatnot or YouTube needs you",
    BANK_FILE_DUE: "A month without a new bank file",
    BELOW_LOWEST_ASKED: "Someone asks to sell below the lowest price",
    BELOW_LOWEST_ANSWERED: "An answer when you asked to sell below the lowest price",
    # Sabo's news (issue 202), one kind per job; services/sabo_watches.py sends them.
    "sabo_sales": "Sabo: sales",
    "sabo_acquisitions": "Sabo: acquisitions",
    "sabo_bookkeeping": "Sabo: bookkeeping",
    "sabo_operations": "Sabo: operations",
}
# Who gets each kind (#582): a notice is written once for everyone, so whoever may not see what is in it doesn't get it.
# A kind that isn't here is only for who may see everything.
WHO_GETS = {
    BANK_LINES: Permission.SEE_BOOKS,
    BANK_FEED_STOPPED: Permission.SEE_BOOKS,
    BACKUP_FAILED: Permission.SEE_BOOKS,
    LOW_VALUE_COUNT: Permission.SEE_CARDS,
    SHOW_ENTRIES: Permission.SEE_BOOKS,
    ACHIEVEMENTS: Permission.SEE_TEAM,
    CALENDAR_REMINDER: Permission.OWN,
    STICKY_NOTE: Permission.OWN,
    TODO_OVERDUE: Permission.OWN,
    SHOW_JOB: Permission.OWN,
    SHOW_MONEY: Permission.SEE_BOOKS,
    SHOW_DRIVE: Permission.SEE_MILEAGE,
    PAPER_EXPIRES: Permission.DOCUMENTS,  # it names papers from folders that login may not see
    EBAY_LISTING_NOT_ENDED: Permission.SEE_CARDS,
    EBAY_SOLD: Permission.SEE_CARDS,
    EBAY_SOLD_TWICE: Permission.SEE_CARDS,
    EBAY_AUCTION_UNSOLD: Permission.SEE_CARDS,
    EBAY_PAYOUT: Permission.SEE_BOOKS,
    EBAY_ACCOUNT_CLOSED: Permission.SEE_CARDS,
    EBAY_NOT_RECEIVED: Permission.SEE_CARDS,
    CONNECTION_BROKE: Permission.CONNECT,
    BANK_FILE_DUE: Permission.KEEP_BOOKS,
    BELOW_LOWEST_ASKED: Permission.SELL_BELOW_LOWEST,
    BELOW_LOWEST_ANSWERED: Permission.OWN,
    "sabo_sales": Permission.SEE_COST,
    "sabo_acquisitions": Permission.SEE_COST,
    "sabo_bookkeeping": Permission.SEE_BOOKS,
    "sabo_operations": Permission.SEE_CARDS,
}
# Not for everybody who may see all figures, such as an accountant.
NOT_BY_FIGURES = (PAPER_EXPIRES, BELOW_LOWEST_ASKED)
# Warnings nobody may switch off: the books are at risk until someone acts.
# A listing that didn't end is a card that can sell twice, and one that did has a buyer waiting for a refund.
LOCKED = frozenset({BANK_FEED_STOPPED, BACKUP_FAILED, EBAY_LISTING_NOT_ENDED, EBAY_SOLD_TWICE, EBAY_ACCOUNT_CLOSED})
# Notices saved before kinds existed get theirs from the screen they open.
KIND_BY_SCREEN = {"reconcile": BANK_LINES, "bank-accounts": BANK_FEED_STOPPED, "backups": BACKUP_FAILED}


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
    session.add(
        Notification(title=title, body=body, screen="reconcile", account_id=connection.account_id, kind=BANK_LINES)
    )


def bank_feed_stopped(session: Session, connection: BankConnection, title: str, what_to_do: str) -> None:
    session.add(
        Notification(
            title=title,
            body=f"{connection.account.name}: new bank transactions are not coming in. {what_to_do}",
            screen="bank-accounts",
            account_id=connection.account_id,
            kind=BANK_FEED_STOPPED,
        )
    )


def backup_failed(session: Session, title: str, body: str, last_worked: datetime | None) -> None:
    """Said once per problem, though the backup is tried every hour. After it has worked again, it is news again."""
    already_said = select(Notification.id).where(Notification.title == title, Notification.body == body)
    if last_worked is not None:
        already_said = already_said.where(Notification.created_at > last_worked)
    if session.scalars(already_said).first() is None:
        session.add(Notification(title=title, body=body, screen="backups", kind=BACKUP_FAILED))


def low_value_pile_short(session: Session, sold: int, had: int, pile_name: str = "") -> None:
    session.add(
        Notification(
            title=f"{sold:,} low-value cards sold, but {pile_name or 'the pile'} had {had:,}",
            body="The pile is at zero now, and the extra cards have no cost. Correct its count under Low-value cards.",
            screen="inventory",
            kind=LOW_VALUE_COUNT,
        )
    )


def show_waits_for_ok(session: Session, show_name: str) -> None:
    session.add(
        Notification(
            title=f"{show_name}: check the bookkeeping and say OK",
            body="The event is finished, but nothing of it is in the books until one of you says OK, in Events.",
            screen="inventory",
            kind=SHOW_ENTRIES,
        )
    )


def show_money_missing(session: Session, show_name: str, payments: int, cents: int) -> None:
    which = "1 payment" if payments == 1 else f"{payments} payments"
    session.add(
        Notification(
            title=f"{show_name}: {dollars(cents)} never came",
            body=f"A week later, {which} by Venmo, Zelle or PayPal can't be found in the bank or statement lines.",
            screen="reconcile",
            kind=SHOW_MONEY,
        )
    )


def keep_show_drives(session: Session, shows: list[tuple[str, date]]) -> None:
    """One notice per show without a drive in the Mileage log. It goes away, for everyone, once there is one."""
    wanted = {
        (f"Log the drive to {name}", f"{day:%B} {day.day}, {day.year}. The miles count, but only once they're logged.")
        for name, day in shows
    }
    said = session.scalars(select(Notification).where(Notification.kind == SHOW_DRIVE)).all()
    stale = [notice.id for notice in said if (notice.title, notice.body) not in wanted]
    session.execute(delete(NotificationRead).where(NotificationRead.notification_id.in_(stale)))
    session.execute(delete(Notification).where(Notification.id.in_(stale)))
    for title, body in sorted(wanted - {(notice.title, notice.body) for notice in said}):
        session.add(Notification(title=title, body=body, screen="mileage", kind=SHOW_DRIVE))


def keep_bank_file_due(session: Session, up_to: date | None) -> None:
    """One notice while a new bank file is due, and none otherwise (``up_to`` is None)."""
    said = session.scalars(select(Notification).where(Notification.kind == BANK_FILE_DUE)).all()
    if up_to is None:
        ids = [notice.id for notice in said]
        session.execute(delete(NotificationRead).where(NotificationRead.notification_id.in_(ids)))
        session.execute(delete(Notification).where(Notification.id.in_(ids)))
    elif not said:
        body = f"Your last one goes up to {up_to:%B} {up_to.day}. Bring in the next one under Settings, Connections."
        title = "It's been a month since your last bank file"
        session.add(Notification(title=title, body=body, screen="connections", kind=BANK_FILE_DUE))


def paper_expires(session: Session, title: str, folder: str) -> None:
    session.add(
        Notification(
            title=title,
            body=f"It is in {folder}, under Operations, Documents.",
            screen="documents",
            kind=PAPER_EXPIRES,
        )
    )


def renewal_unpaid(session: Session, name: str, cost: str, folder: str) -> None:
    session.add(
        Notification(
            title=f"Was {name} paid another way?",
            body=(
                f"It was renewed 30 days ago, and no payment of {cost} was found. Say how it was paid under "
                f"Operations, Documents, in {folder}."
            ),
            screen="documents",
            kind=PAPER_EXPIRES,
        )
    )


def sold_on_ebay(session: Session, serials: list[str], gone: list[str]) -> None:
    """eBay sold these cards (#231, step 3). ``gone`` had already left another way: they sold twice."""
    if serials:
        title = f"{serials[0]} sold on eBay" if len(serials) == 1 else f"{len(serials)} cards sold on eBay"
        body = f"{', '.join(serials)}: pull and ship. It books when the payout comes."
        session.add(Notification(title=title, body=body, screen="sabo", kind=EBAY_SOLD))
    if gone:
        title = f"Sold twice: {', '.join(gone)}"
        body = (
            "eBay sold a card that had already left another way. Cancel the eBay order today: see the red bar on top."
        )
        session.add(Notification(title=title, body=body, screen="sabo", kind=EBAY_SOLD_TWICE))


def auction_without_buyer(session: Session, serial: str, still_for_sale: bool) -> None:
    title = f"Nobody won the auction of {serial}"
    body = (
        "eBay keeps it for sale at a fixed price now. Look at that price, or end the listing."
        if still_for_sale
        else "It is on Hold again. List it again when you want to."
    )
    session.add(Notification(title=title, body=body, screen="sabo", kind=EBAY_AUCTION_UNSOLD))


def not_received(session: Session, order_id: str, what: str) -> None:
    title = f"A buyer says {what or 'an eBay order'} hasn't arrived"
    body = f"eBay order {order_id}. Answer on eBay in time: send the tracking, or refund. CARDLOT follows how it ends."
    session.add(Notification(title=title, body=body, screen="returns", kind=EBAY_NOT_RECEIVED))


def lost_in_the_mail(session: Session, order_id: str, serial: str) -> None:
    """``serial`` empty: refunded too, but a person has to say which card it is."""
    title = (
        f"{serial} was refunded and is marked Lost" if serial else f"eBay order {order_id} was refunded: which card?"
    )
    body = (
        f"The buyer of eBay order {order_id} never got it. The claim to file is on Home."
        if serial
        else "The buyer never got it. Mark the card that is lost under Inventory, Returns and lost cards."
    )
    session.add(Notification(title=title, body=body, screen="returns", kind=EBAY_NOT_RECEIVED))


def sold_on_ebay_too_many(session: Session, serial: str, sold: int, missing: int) -> None:
    """eBay sold more cards of a group than are left (#476). Said once: the order is kept from then on."""
    title = f"eBay sold {sold} of {serial}, but {sold - missing} {'is' if sold - missing == 1 else 'are'} left"
    body = "Count the cards. If they aren't there, cancel the order on eBay today, or send the buyer what you have."
    session.add(Notification(title=title, body=body, screen="sabo", kind=EBAY_SOLD_TWICE))


def sold_on_ebay_which(session: Session, order_id: str, serials: list[str]) -> None:
    """An order for a listing with several cards (#476), said once though the order is seen many times."""
    title = f"eBay order {order_id}: which cards were sold?"
    if session.scalars(select(Notification.id).where(Notification.title == title)).first() is not None:
        return
    more = " and more" if len(serials) > MOST_SERIALS else ""
    body = (
        f"CARDLOT can't tell which of {', '.join(serials[:MOST_SERIALS])}{more}. Put them aside, and pick them when "
        "the payout comes. To lock one until then, open the card and type the order's number."
    )
    session.add(Notification(title=title, body=body, screen="payouts", kind=EBAY_SOLD))


def ebay_payout_came_in(session: Session, payout_ref: str, net_cents: int, needs_a_look: bool) -> None:
    """CARDLOT fetched it by itself (#229): a draft until Jesse approves it."""
    body = "Some of its lines need a look first. " if needs_a_look else ""
    session.add(
        Notification(
            title=f"eBay payout {payout_ref} came in: {dollars(net_cents)}",
            body=f"{body}For the approver: check it and approve it, under Bookkeeping › Payouts.",
            screen="payouts",
            kind=EBAY_PAYOUT,
        )
    )


def ebay_payout_refused(session: Session, problem: str) -> None:
    """Said once, though CARDLOT tries it again every hour."""
    title = "An eBay payout couldn't be brought in"
    said = select(Notification.id).where(Notification.title == title, Notification.body == problem)
    if session.scalars(said).first() is None:
        session.add(Notification(title=title, body=problem, screen="payouts", kind=EBAY_PAYOUT))


def ebay_account_closed(session: Session) -> None:
    title = "Your eBay account was closed"
    body = (
        "eBay says the account CARDLOT was connected to is closed. CARDLOT deleted its sign-in and listing numbers, "
        "and its Listed cards are on Hold again. Your books stay. Sell on eBay again? Connect another account."
    )
    session.add(Notification(title=title, body=body, screen="sabo", kind=EBAY_ACCOUNT_CLOSED))


def below_lowest_asked(session: Session, name: str, serial: str) -> None:
    session.add(
        Notification(
            title=f"{name} asks to sell {serial} below its lowest price",
            body="Say yes or no in the bar at the top of any page.",
            screen="home",
            kind=BELOW_LOWEST_ASKED,
        )
    )


def below_lowest_answered(session: Session, asked_by: User, serial: str, is_yes: bool) -> None:
    if is_yes:
        title = f"Yes: you may sell {serial} below its lowest price"
        body = "Save the sale again. It counts once, for the price you asked for or more."
    else:
        title, body = f"No: don't sell {serial} below its lowest price", "Nothing was sold."
    session.add(
        Notification(title=title, body=body, screen="home", kind=BELOW_LOWEST_ANSWERED, for_username=asked_by.username)
    )


def keep_connection_broke(session: Session, name: str, problem: str) -> None:
    """One notice while the connection to ``name`` needs a person, with what is wrong now; none when ``problem`` is
    empty. Saves by itself, because it is also called when a page only reads."""
    title = f"The connection to {name} needs you"
    if _says(session, title) == ([problem] if problem else []):
        return
    start_transaction(session)  # two pages can find the same problem at once: the second one looks again
    said = session.scalars(_connection_notices(title)).all()
    if problem and said:
        said[0].body = problem
    elif problem:
        session.add(Notification(title=title, body=problem, screen="connections", kind=CONNECTION_BROKE))
    else:
        ids = [notice.id for notice in said]
        session.execute(delete(NotificationRead).where(NotificationRead.notification_id.in_(ids)))
        session.execute(delete(Notification).where(Notification.id.in_(ids)))
    session.commit()


def _connection_notices(title: str) -> Select[tuple[Notification]]:
    return select(Notification).where(Notification.kind == CONNECTION_BROKE, Notification.title == title)


def _says(session: Session, title: str) -> list[str]:
    return [notice.body for notice in session.scalars(_connection_notices(title))]


def latest(session: Session, user: User) -> list[tuple[Notification, bool]]:
    """Newest first, each with whether this person has read it. Kinds this person switched off are left out in the
    query itself, so a run of hidden notices can't push a warning out of the newest 50."""
    read_ids = set(session.scalars(select(NotificationRead.notification_id).where(NotificationRead.user_id == user.id)))
    newest = (
        select(Notification)
        .where(or_(Notification.for_username == "", Notification.for_username == user.username))
        .order_by(Notification.id.desc())
    )
    hidden = hidden_kinds(session, user)
    if not shows_figures(permissions_of(user)):
        newest = newest.where(Notification.kind.in_(kinds_for(user)))
    else:
        hidden += [kind for kind in NOT_BY_FIGURES if not may(user, WHO_GETS[kind])]
    if hidden:
        newest = newest.where(Notification.kind.not_in(hidden))
    shown = session.scalars(newest.limit(LATEST_SHOWN))
    return [(notification, notification.id in read_ids) for notification in shown]


def kinds_for(user: User) -> list[str]:
    return [kind for kind in KINDS if kind in WHO_GETS and may(user, WHO_GETS[kind])]


def may_see(user: User, kind: str) -> bool:
    """As ``latest`` has it, without what they switched off."""
    if shows_figures(permissions_of(user)) and kind not in NOT_BY_FIGURES:
        return True
    return kind in WHO_GETS and may(user, WHO_GETS[kind])


def mark(session: Session, user: User, notification_ids: list[int], read: bool) -> None:
    """Mark read or unread for this person only. Ids that do not exist are ignored."""
    known = set(session.scalars(select(Notification.id).where(Notification.id.in_(notification_ids))))
    session.execute(
        delete(NotificationRead).where(NotificationRead.user_id == user.id, NotificationRead.notification_id.in_(known))
    )
    if read:
        session.add_all(NotificationRead(notification_id=known_id, user_id=user.id) for known_id in known)


def hidden_kinds(session: Session, user: User) -> list[str]:
    """The kinds this person switched off. A locked kind is never hidden, even if an old row says so."""
    off = select(NotificationSetting.kind).where(NotificationSetting.user_id == user.id, ~NotificationSetting.shown)
    return [kind for kind in session.scalars(off) if kind in KINDS and kind not in LOCKED]


def settings(session: Session, user: User) -> list[tuple[str, str, bool, bool]]:
    """Each kind as (kind, label, shown, locked), for Settings › Notifications."""
    hidden = set(hidden_kinds(session, user))
    theirs = KINDS if shows_figures(permissions_of(user)) else kinds_for(user)
    return [(kind, KINDS[kind], kind not in hidden, kind in LOCKED) for kind in theirs]


def save_settings(session: Session, user: User, shown_by_kind: dict[str, bool]) -> None:
    """Only this person's own rows. Refuses unknown kinds and switching off a locked one, before saving anything."""
    for kind, shown in shown_by_kind.items():
        if kind not in KINDS:
            raise BookkeepingError(f'There is no kind of notification called "{kind}".')
        if kind in LOCKED and not shown:
            raise BookkeepingError(f'"{KINDS[kind]}" is always on: the books need someone to act on it.')
    before = set(hidden_kinds(session, user))
    for kind, shown in shown_by_kind.items():
        row = session.get(NotificationSetting, (user.id, kind))
        if row is None:
            session.add(NotificationSetting(user_id=user.id, kind=kind, shown=shown))
        else:
            row.shown = shown
    session.flush()
    after = set(hidden_kinds(session, user))
    if before != after:
        changes = [f"{KINDS[kind]}: off" for kind in sorted(after - before)]
        changes += [f"{KINDS[kind]}: on" for kind in sorted(before - after)]
        audit.log(session, user, "user.notification_settings", "user", user.id, "; ".join(changes))


def fill_missing_kinds(session: Session) -> None:
    """At startup: notices saved before kinds existed get one from the screen they open. Only empty kinds change."""
    for screen, kind in KIND_BY_SCREEN.items():
        unset = update(Notification).where(Notification.kind == "", Notification.screen == screen)
        session.execute(unset.values(kind=kind))
