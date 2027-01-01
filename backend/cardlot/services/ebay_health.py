"""Whether CARDLOT can still work with eBay, and what to do when it can't (#231, step 5).

The regular check (ebay_orders.keep_checking) saves here what eBay answered. A sign-in that ended, changed keys or a
missing permission counts at once; eBay refusing or not answering only after WAIT_FOR_EBAY, because that often passes by
itself. A listing CARDLOT couldn't end counts too. While something is wrong there is one notice for everyone, with the
reason, since when, the cards at risk and the fix. It goes away by itself once it works again.

Never connected isn't a failure: then nothing is saved here and nothing is said.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import us_time
from ..ebay import CONNECTION_FAILED, EBAY_OFF, HTTP_FORBIDDEN, NOT_APPROVED, SIGN_IN_AGAIN, WRONG_KEYS, EbayError
from ..models import (
    Card,
    CardStatus,
    EbayConnection,
    EbayHealth,
    Notification,
    NotificationRead,
    ShowStatus,
    StillLiveOnEbay,
    WhatnotShow,
    WhatnotShowCard,
    utcnow,
)
from . import business, token_cipher
from .notifications import EBAY_LISTING_NOT_ENDED

WAIT_FOR_EBAY = timedelta(minutes=15)
WAIT_FOR_PAYOUTS = timedelta(hours=3)  # they are asked for once an hour, so this is a few tries
WAIT_FOR_NOTICES = timedelta(days=1)  # nothing is lost meanwhile: they wait at the receiver
BY_FILE = "drop the payout file under Bookkeeping › Payouts (on eBay: Seller Hub › Payments › Reports)"
SIGN_IN, KEYS, PERMISSION, NO_ANSWER, REFUSED, LISTING, PAYOUTS, NOTICES, OFF = (
    "sign_in",
    "keys",
    "permission",
    "no_answer",
    "refused",
    "listing",
    "payouts",
    "notices",
    "off",
)
LISTINGS_ARE_FINE = (PAYOUTS, NOTICES)  # with these, no card can sell twice
NEEDS_JESSE = (SIGN_IN, KEYS, PERMISSION)  # these never pass by themselves, so they count at once
AT_ONCE = (*NEEDS_JESSE, OFF)
KEYS_GONE = "KEYS_GONE"
REASON_LENGTH = EbayHealth.reason.type.length

FIXES = {
    SIGN_IN: "The approver needs to connect eBay again.",
    KEYS: "The approver needs to check CARDLOT's eBay keys under Settings › Connections.",
    PERMISSION: "The approver needs to add the missing permission to CARDLOT's eBay keys, then connect eBay again.",
    NO_ANSWER: "Check the internet connection. CARDLOT keeps trying.",
    OFF: "Ask whoever runs CARDLOT for you why, and when it goes on again.",
    REFUSED: "CARDLOT keeps trying. If it stays like this, the approver needs to connect eBay again.",
}

# Set to make the regular check look right away: a listed card just left, or Jesse just connected eBay.
look_now = threading.Event()


@dataclass(frozen=True)
class Problem:
    kind: str
    since: datetime
    title: str
    body: str
    newest_row: int = 0  # for a listing that won't end: the newest one, so another one is news again


def _the_row(session: Session) -> EbayHealth | None:
    return session.scalars(select(EbayHealth)).first()


def _row(session: Session) -> EbayHealth:
    row = _the_row(session)
    if row is None:
        row = EbayHealth()
        session.add(row)
        session.flush()
    return row


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)  # SQLite drops the offset


# Saving what eBay answered


def looked(session: Session) -> None:
    """eBay answered the quick look for new orders. Doesn't prove that listings can be ended, so it clears nothing."""
    _row(session).last_ok_at = utcnow()


def worked(session: Session) -> None:
    """The whole check went through: sign-in, permissions and orders."""
    row = _row(session)
    row.last_ok_at = utcnow()
    row.failing_since, row.kind, row.reason = None, "", ""


def failed(session: Session, problem: EbayError) -> None:
    row = _row(session)
    row.failing_since = row.failing_since or utcnow()
    row.kind, reason = _what(problem)
    row.reason = reason[:REASON_LENGTH]


def payouts_came(session: Session) -> None:
    """eBay was asked for payouts and answered, whether there was a new one or not."""
    row = _row(session)
    row.payouts_came_at, row.payouts_failing_since, row.payouts_reason = utcnow(), None, ""


def payouts_failed(session: Session, problem: Exception) -> None:
    row = _row(session)
    row.payouts_failing_since = row.payouts_failing_since or utcnow()
    row.payouts_reason = str(problem)[:REASON_LENGTH]


def notices_came(session: Session) -> None:
    """The account deletion notices were picked up, whether there was one or not (#462)."""
    row = _the_row(session)
    if row is not None:
        row.notices_failing_since, row.notices_reason = None, ""


def notices_failed(session: Session, problem: Exception) -> None:
    row = _row(session)
    row.notices_failing_since = row.notices_failing_since or utcnow()
    row.notices_reason = str(problem)[:REASON_LENGTH]


def not_received_read(session: Session, problem: Exception | None = None) -> None:
    """Buyers' "it never arrived" requests were asked for (#318). It needs a permission of its own, so without it
    nothing else is wrong: only the page with lost cards says so."""
    _row(session).not_received_problem = str(problem)[:REASON_LENGTH] if problem else ""


def not_received_problem(session: Session) -> str:
    row = _the_row(session)
    return row.not_received_problem if row else ""


def payouts_last_came(session: Session) -> datetime | None:
    row = _the_row(session)
    return _aware(row.payouts_came_at) if row and row.payouts_came_at else None


def forget(session: Session) -> None:
    """For the practice copy, where eBay is always off: a problem copied along with the books isn't one there."""
    session.execute(delete(EbayHealth))
    _drop_notices(session)


def disconnected(session: Session) -> None:
    """A person ended the sign-in, which is no failure. When eBay last answered stays: after the next sign-in, the first
    check looks that far back for orders. A listing that wouldn't end is still a problem."""
    row = _the_row(session)
    if row is None:
        return
    row.failing_since, row.kind, row.reason = None, "", ""
    row.payouts_failing_since, row.payouts_reason, row.not_received_problem = None, "", ""
    keep_notice(session)


def keys_gone(session: Session) -> None:
    """The server started without eBay keys, though eBay was connected before."""
    if session.scalars(select(EbayConnection.id)).first() is not None:
        failed(session, EbayError(KEYS_GONE, "CARDLOT's eBay keys are no longer on the server."))
        keep_notice(session)


def _what(problem: EbayError) -> tuple[str, str]:
    """The kind of problem, and what stopped in one plain sentence."""
    if problem.code == KEYS_GONE:
        return KEYS, str(problem)
    if isinstance(problem.__cause__, token_cipher.InvalidToken):
        return SIGN_IN, "CARDLOT can't open the saved eBay sign-in, as after a move to another computer."
    if problem.code in WRONG_KEYS:
        return KEYS, "CARDLOT's eBay keys changed."
    if problem.code == SIGN_IN_AGAIN:
        return SIGN_IN, "The eBay sign-in ended."
    if problem.code == NOT_APPROVED or problem.status == HTTP_FORBIDDEN:
        return PERMISSION, "CARDLOT's eBay sign-in is missing a permission."
    if problem.code == EBAY_OFF:
        return OFF, "eBay is switched off for this business."
    if problem.code == CONNECTION_FAILED:
        return NO_ANSWER, "CARDLOT can't reach eBay."
    return REFUSED, str(problem)


# What is wrong now


def last_looked(session: Session) -> datetime | None:
    row = _the_row(session)
    return _aware(row.last_ok_at) if row and row.last_ok_at else None


def problem_now(session: Session, now: datetime | None = None) -> Problem | None:
    now = now or utcnow()
    row = _the_row(session)
    if row is not None and row.failing_since is not None:
        since = _aware(row.failing_since)
        if row.kind in AT_ONCE or now - since >= WAIT_FOR_EBAY:
            return Problem(
                row.kind, since, f"Sabo can't end eBay listings since {_clock(session, since)}", _body(session, row)
            )
    stuck = _stuck(session)
    if not stuck:
        return _payouts_problem(session, row, now) or _notices_problem(session, row, now)
    since = min(_aware(each.end_failing_since or each.left_at) for each in stuck)
    title = (
        f"{stuck[0].card.serial} may still be for sale on eBay"
        if len(stuck) == 1
        else f"{len(stuck)} cards may still be for sale on eBay"
    )
    reasons = " ".join(dict.fromkeys(each.end_problem for each in stuck))
    body = (
        f"Since {_clock(session, since)}, CARDLOT couldn't end the eBay listing of "
        f"{', '.join(each.card.serial for each in stuck)}. {reasons} "
        "End it on eBay (More actions, End listing), or try again from Sabo's Operations tab."
    )
    return Problem(LISTING, since, title, body, max(each.id for each in stuck))


def _payouts_problem(session: Session, row: EbayHealth | None, now: datetime) -> Problem | None:
    """Only payouts don't come in: the listings and orders are fine."""
    if row is None or row.payouts_failing_since is None:
        return None
    since = _aware(row.payouts_failing_since)
    if now - since < WAIT_FOR_PAYOUTS:
        return None
    body = f"{row.payouts_reason} CARDLOT keeps trying. Until then, {BY_FILE}."
    return Problem(PAYOUTS, since, f"eBay payouts aren't coming in since {_clock(session, since)}", body)


def _notices_problem(session: Session, row: EbayHealth | None, now: datetime) -> Problem | None:
    if row is None or row.notices_failing_since is None:
        return None
    since = _aware(row.notices_failing_since)
    if now - since < WAIT_FOR_NOTICES:
        return None
    body = (
        f"{row.notices_reason} CARDLOT keeps trying, and the notices wait. The approver needs to look at it: eBay "
        "tells CARDLOT which accounts are closed, and can take CARDLOT's eBay keys away if it doesn't act on that."
    )
    return Problem(NOTICES, since, f"eBay's notices can't be picked up since {_clock(session, since)}", body)


def _body(session: Session, row: EbayHealth) -> str:
    count = len(cards_at_risk(session))
    risk = (
        "No card is listed right now."
        if not count
        else f"{count:,} listed {'card' if count == 1 else 'cards'} could sell twice."
    )
    return f"{row.reason} {risk} {FIXES[row.kind]} Until then, end listings by hand, and {BY_FILE}."


def _clock(session: Session, when: datetime) -> str:
    zone = business.clock(session)
    here = us_time.local(zone, when)
    clock = here.strftime("%I:%M %p").lstrip("0")
    is_today = here.date() == us_time.local(zone, utcnow()).date()
    return clock if is_today else f"{here:%B} {here.day}, {clock}"


def _stuck(session: Session) -> list[StillLiveOnEbay]:
    """Listings CARDLOT tried to end by itself, and couldn't."""
    query = select(StillLiveOnEbay).where(StillLiveOnEbay.ended_at.is_(None), StillLiveOnEbay.end_problem != "")
    return list(session.scalars(query.order_by(StillLiveOnEbay.id)))


def cards_at_risk(session: Session) -> list[Card]:
    """Cards eBay may be selling now: the Listed ones, and those that left while their listing may still be up. A card
    on a running Whatnot show stays Listed, but its listing may be ended already."""
    waiting = select(StillLiveOnEbay.card_id).where(StillLiveOnEbay.ended_at.is_(None))
    in_a_show = (
        select(WhatnotShowCard.card_id)
        .join(WhatnotShow, WhatnotShow.id == WhatnotShowCard.show_id)
        .where(WhatnotShow.status == ShowStatus.OPEN)
    )
    ended = select(StillLiveOnEbay.card_id).where(StillLiveOnEbay.ended_at.is_not(None))
    taken_down = Card.id.in_(in_a_show) & Card.id.in_(ended)
    listed = (Card.status == CardStatus.LISTED) & (Card.ebay_order_id == "") & ~taken_down
    return list(session.scalars(select(Card).where(listed | Card.id.in_(waiting)).order_by(Card.serial)))


# The one notice


def keep_notice(session: Session, now: datetime | None = None) -> None:
    """One notice while something is wrong, none when it works. Its words follow what is true now, and it is a new
    notice only when the kind of problem changes or another listing won't end."""
    session.flush()
    problem = problem_now(session, now)
    if problem is None:
        _drop_notices(session)
        row = _the_row(session)
        if row is not None:
            row.said_kind, row.said_row = "", 0
        return
    row = _row(session)
    last = session.scalars(
        select(Notification).where(Notification.kind == EBAY_LISTING_NOT_ENDED).order_by(Notification.id.desc())
    ).first()
    if last is not None and row.said_kind == problem.kind and problem.newest_row <= row.said_row:
        last.title, last.body = problem.title, problem.body
        return
    _drop_notices(session)
    session.add(Notification(title=problem.title, body=problem.body, screen="sabo", kind=EBAY_LISTING_NOT_ENDED))
    row.said_kind, row.said_row = problem.kind, problem.newest_row


def _drop_notices(session: Session) -> None:
    ours = list(session.scalars(select(Notification.id).where(Notification.kind == EBAY_LISTING_NOT_ENDED)))
    if ours:
        session.execute(delete(NotificationRead).where(NotificationRead.notification_id.in_(ours)))
        session.execute(delete(Notification).where(Notification.id.in_(ours)))
