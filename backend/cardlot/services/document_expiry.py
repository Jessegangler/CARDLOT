"""Papers that run out, such as licenses (issue 234): when each expires, how often it renews, what that costs, the
reminders, and Renew.

These facts sit on the version they belong to, so an earlier version keeps its own date. Nothing here touches the
books: ``renewal_costs`` takes the cost there.
"""

from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass, replace
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Document, User
from ..money import dollars
from ..permissions import Permission, require
from . import business, notifications
from .document_folders import folders_for
from .documents import document_to_change, newest_versions, put_in_place
from .expense_kinds import pickable_accounts

# How many days before the date everyone is reminded, once each.
REMIND_DAYS_BEFORE = (60, 30, 7, 0)
LONGEST_RENEWAL_MONTHS = 50 * 12
EARLIEST_YEAR, LATEST_YEAR = 2000, 2200  # outside these, the year is a typing mistake
LONGEST_WEB_ADDRESS = 500


@dataclass(frozen=True)
class Expiry:
    """``renews_every_months`` None: it doesn't renew. ``renewal_cost_cents`` None: not said, which isn't $0."""

    expires_on: date | None = None
    renews_every_months: int | None = None
    renewal_cost_cents: int | None = None
    renew_at: str = ""
    cost_account_id: int | None = None  # the account the cost goes to; None: not picked yet


def days_left(document: Document, today: date) -> int | None:
    """Below zero once it has expired."""
    return (document.expires_on - today).days if document.expires_on else None


def expires_words(left: int) -> str:
    if left == 0:
        return "expires today"
    days = "1 day" if abs(left) == 1 else f"{abs(left)} days"
    return f"expires in {days}" if left > 0 else f"expired {days} ago"


def next_expiry(document: Document, today: date) -> date | None:
    """The date to suggest when renewing: the next one after today, so a license renewed late isn't out again."""
    if document.expires_on is None or not document.renews_every_months:
        return None
    months = document.renews_every_months
    while (following := _months_later(document.expires_on, months)) <= today:
        months += document.renews_every_months
    return following


def papers_that_expire(session: Session, user: User) -> list[Document]:
    """What this login may see, the first to run out first."""
    dated = newest_versions().where(Document.expires_on.is_not(None), Document.folder.in_(folders_for(session, user)))
    return list(session.scalars(dated.order_by(Document.expires_on, Document.id)))


def checked(session: Session, expiry: Expiry, account_before: int | None = None) -> Expiry:
    """Without a date there is nothing else to keep. An account picked before stays, also if it is hidden by now."""
    if expiry.expires_on is None:
        return Expiry()
    if not EARLIEST_YEAR <= expiry.expires_on.year <= LATEST_YEAR:
        raise BookkeepingError("Check the year of the expiration date.")
    if expiry.renews_every_months is not None and not 1 <= expiry.renews_every_months <= LONGEST_RENEWAL_MONTHS:
        raise BookkeepingError("It can renew every month at the most often, and every 50 years at the least.")
    if expiry.renewal_cost_cents is not None and expiry.renewal_cost_cents < 0:
        raise BookkeepingError("What renewing costs can't be below $0.")
    if expiry.cost_account_id not in (None, account_before, *(each.id for each in pickable_accounts(session))):
        raise BookkeepingError("Pick one of the accounts in the list for what renewing costs.")
    return replace(expiry, renew_at=_web_address(expiry.renew_at))


def set_expiry(session: Session, user: User, document_id: int, expiry: Expiry) -> Document:
    """Adds, changes or (without a date) removes it."""
    require(user, "say when documents expire", Permission.DOCUMENTS)
    document = document_to_change(session, document_id)
    wanted = checked(session, expiry, document.cost_account_id)
    if wanted == _expiry_of(document):
        return document
    if wanted.expires_on != document.expires_on:
        document.reminded_days_before = None
    _write(document, wanted)
    audit.log(session, user, "document.expiry", "document", document.id, f"{document.name} {_in_words(wanted)}")
    return document


def renew(
    session: Session,
    user: User,
    document_id: int,
    expires_on: date,
    cost_cents: int,
    file_name: str,
    data: bytes,
    files_dir: Path | None,
    cost_account_id: int | None = None,
) -> Document:
    """The new paper takes the old one's place, with its settings, the new date and what it cost this time, which
    waits for its payment. Without a ``cost_account_id`` the one picked before stays."""
    require(user, "renew documents", Permission.DOCUMENTS)
    before = document_to_change(session, document_id)
    if before.expires_on is None:
        raise BookkeepingError(f"{before.name} has no expiration date yet. Add one first.")
    if expires_on <= before.expires_on:
        raise BookkeepingError(f"The new date must be after the old one, {_day(before.expires_on)}.")
    account = cost_account_id or before.cost_account_id
    wanted = Expiry(expires_on, before.renews_every_months, cost_cents, before.renew_at, account)
    wanted = checked(session, wanted, before.cost_account_id)
    _, new = put_in_place(session, user, document_id, file_name, data, files_dir)
    _write(new, wanted)
    new.reminded_days_before = None
    new.renewed_on = business.today(session)
    new.cost_entry_id, new.cost_paid_another_way, new.cost_asked = None, False, False
    detail = f"{new.name} in {new.folder}, now expires {_day(expires_on)}, cost {dollars(cost_cents)}"
    audit.log(session, user, "document.renew", "document", new.id, detail)
    return new


def announce_expiring(session: Session, today: date) -> int:
    """Puts each reminder that has come due in the bell, once. After days with CARDLOT off, only the latest one that
    was missed. Gives back how many were new."""
    soon = Document.expires_on <= today + timedelta(days=max(REMIND_DAYS_BEFORE))
    said = 0
    for document in session.scalars(newest_versions().where(soon)):
        left = days_left(document, today)
        due = min(days for days in REMIND_DAYS_BEFORE if left <= days)
        if document.reminded_days_before is not None and document.reminded_days_before <= due:
            continue
        document.reminded_days_before = due
        notifications.paper_expires(session, f"{document.name} {expires_words(left)}", document.folder)
        said += 1
    session.flush()
    return said


def _expiry_of(document: Document) -> Expiry:
    return Expiry(
        document.expires_on,
        document.renews_every_months,
        document.renewal_cost_cents,
        document.renew_at or "",
        document.cost_account_id,
    )


def _write(document: Document, expiry: Expiry) -> None:
    document.expires_on = expiry.expires_on
    document.renews_every_months = expiry.renews_every_months
    document.renewal_cost_cents = expiry.renewal_cost_cents
    document.renew_at = expiry.renew_at
    document.cost_account_id = expiry.cost_account_id


def _months_later(day: date, months: int) -> date:
    """The same day of a later month, or that month's last day: February 29 becomes February 28."""
    years, month = divmod(day.month - 1 + months, 12)
    year, month = day.year + years, month + 1
    return date(year, month, min(day.day, monthrange(year, month)[1]))


def _web_address(typed: str) -> str:
    """It becomes a link, so only a real web address is kept, never "javascript:" and the like."""
    address = typed.strip()
    if not address:
        return ""
    try:
        parts = urlsplit(address)
        is_web = parts.scheme in ("http", "https") and bool(parts.hostname)
    except ValueError:
        is_web = False
    if not is_web or len(address) > LONGEST_WEB_ADDRESS or any(each.isspace() for each in address):
        raise BookkeepingError("Give the whole web address where you renew it, starting with https://.")
    return address


def _day(day: date) -> str:
    return f"{day:%B} {day.day}, {day.year}"


def _in_words(expiry: Expiry) -> str:
    if expiry.expires_on is None:
        return "no longer has an expiration date"
    months = expiry.renews_every_months
    every = f"renews every {months} months" if months else "doesn't renew"
    if months and months % 12 == 0:
        every = "renews every year" if months == 12 else f"renews every {months // 12} years"
    elif months == 1:
        every = "renews every month"
    cost = "" if expiry.renewal_cost_cents is None else f", for {dollars(expiry.renewal_cost_cents)}"
    return f"expires {_day(expiry.expires_on)}, {every}{cost}"
