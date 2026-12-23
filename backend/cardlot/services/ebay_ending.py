"""Ending an eBay listing from CARDLOT (#231, step 2), for a card that left us another way while it was Listed.

A person clicks "End the listing" on the "Still live on eBay" list. Only when Jesse turned on the switch "End a listing
by itself when its card is sold somewhere else" does CARDLOT end one without a click (CONTRIBUTING.md, eBay section):
right after the save in which the card left, so a sale that fails to save never ends a listing.

Ending is eBay's withdrawOffer, then a look at the offer to check that the listing really ended. Only listings CARDLOT
made have an offer; one made on eBay by hand stays on the list for a person to end there and tick off. Every call goes
through the eBay client, which keeps to eBay's call limits (ebay_limits.py).
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import event, select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..ebay import EbayClient, EbayError
from ..ebay_limits import SLOW_DOWN
from ..errors import BookkeepingError, NotFound
from ..models import CardStatus, EbayAutoEnd, StillLiveOnEbay, User, utcnow
from . import ebay_account, notifications, restore_pending
from .ledger import require_approver, require_writer

logger = logging.getLogger(__name__)

SWITCH_WORDS = "End a listing by itself when its card is sold somewhere else"
# Where card_leaving leaves the rows to end once the save is done, in the session's own ``info``.
WAITING_TO_END = "ebay_listings_to_end"
NOT_ENDED = "NOT_ENDED"
END_PROBLEM_LENGTH = 255  # StillLiveOnEbay.end_problem
# eBay's answers that mean it refused this request itself (4xx), as opposed to not being reached or failing.
HTTP_REFUSED_FIRST, HTTP_REFUSED_LAST = 400, 499
SOLD_ON_EBAY = "SOLD_ON_EBAY"
MADE_BY_HAND = (
    "This listing was made on eBay by hand, so CARDLOT can't end it. On eBay: More actions, End listing. "
    "Then tick it here."
)
NOT_CONNECTED = "eBay is not connected. On eBay: More actions, End listing. Then tick it here."
# #231: automatic ending ships only together with step 5 (retrying, the eBay watch), so the switch can't go on yet.
SWITCH_READY = False
NOT_READY = (
    "This switch comes with step 5 of #231, when CARDLOT also retries endings by itself. "
    'Until then, use "End the listing".'
)


@dataclass(frozen=True)
class AutoEndSetting:
    on: bool
    changed_at: datetime | None
    changed_by: str  # a username, or "" when nobody has changed it yet


def is_live_offer(offer: dict[str, Any]) -> bool:
    """A published offer whose listing is for sale now."""
    listing = offer.get("listing") or {}
    return offer.get("status") == "PUBLISHED" and listing.get("listingStatus") == "ACTIVE"


# The switch


def auto_end_setting(session: Session) -> AutoEndSetting:
    row = session.scalars(select(EbayAutoEnd)).first()
    if row is None:
        return AutoEndSetting(on=False, changed_at=None, changed_by="")
    return AutoEndSetting(row.is_on, row.changed_at, row.changed_by.username if row.changed_by else "")


def set_auto_end(session: Session, user: User, on: bool) -> AutoEndSetting:
    """Only the approver (Jesse) may change it. Shows in History."""
    require_approver(user, f'change "{SWITCH_WORDS}"')
    if on and not SWITCH_READY:
        raise BookkeepingError(NOT_READY)
    row = session.scalars(select(EbayAutoEnd)).first()
    if row is None:
        row = EbayAutoEnd(is_on=False)
        session.add(row)
    if row.is_on != on:
        row.is_on, row.changed_at, row.changed_by = on, utcnow(), user
        audit.log(session, user, "ebay.auto_end", "ebay", "", "on" if on else "off")
    session.flush()
    return auto_end_setting(session)


# Ending one listing


def can_end(row: StillLiveOnEbay, connected: bool) -> bool:
    """Whether "End the listing" is offered: eBay is connected and CARDLOT made the listing."""
    return connected and bool(row.ebay_offer_id)


def end_listing(session: Session, ebay: EbayClient | None, user: User, row_id: int) -> None:
    """A person clicked "End the listing". When eBay can't be reached or refuses, the EbayError says so, and the row
    stays on the list."""
    require_writer(user, "end eBay listings")
    row = session.get(StillLiveOnEbay, row_id)
    if row is None:
        raise NotFound(f"Nothing on the list has number {row_id}.")
    if row.ended_at is not None:
        raise BookkeepingError(f"The listing for {row.card.serial} is already ended.")
    if not row.ebay_offer_id:
        raise BookkeepingError(MADE_BY_HAND)
    if ebay is None or ebay_account.connection(session, ebay) is None:
        raise BookkeepingError(NOT_CONNECTED)
    restore_pending.check_ebay_allowed(session)  # after a restore, nothing goes to eBay until the hold is lifted
    _end_on_ebay(ebay, ebay_account.seller_token(session, ebay), row)
    _mark_ended(session, user, row)


def _end_on_ebay(ebay: EbayClient, token: str, row: StillLiveOnEbay) -> None:
    """Withdraw the offer, then check with eBay that its listing is no longer for sale."""
    try:
        ebay.withdraw_offer(token, row.ebay_offer_id)
    except EbayError as refused:
        # eBay refuses to withdraw an offer whose listing already ended, so a refusal is checked against the offer.
        # Not reached, slowed down, or eBay's own failure: nothing is known, so it stays a failure.
        if refused.code == SLOW_DOWN or not HTTP_REFUSED_FIRST <= refused.status <= HTTP_REFUSED_LAST:
            raise
        _check_ended(ebay.offer(token, row.ebay_offer_id), row, refused)
        return
    _check_ended(ebay.offer(token, row.ebay_offer_id), row)


def _check_ended(offer: dict[str, Any], row: StillLiveOnEbay, refused: EbayError | None = None) -> None:
    listing = offer.get("listing") or {}
    if int(listing.get("soldQuantity") or 0) > 0:
        raise EbayError(
            SOLD_ON_EBAY,
            f"eBay says the listing for {row.card.serial} has already sold there, so the card may have sold twice. "
            "Check its eBay orders now.",
        )
    if is_live_offer(offer):
        if refused is not None:
            raise refused
        raise EbayError(NOT_ENDED, f"eBay still shows the listing for {row.card.serial} for sale. End it on eBay.")


def _mark_ended(session: Session, user: User | None, row: StillLiveOnEbay) -> None:
    """``user`` is None when CARDLOT ended it by itself; History then says CARDLOT did it."""
    row.ended_at, row.ended_by_id, row.end_problem = utcnow(), user.id if user else None, ""
    detail = f"{row.card.serial}, item {row.ebay_item_id}" if row.ebay_item_id else row.card.serial
    audit.log(session, user, "ebay.listing_ended", "card", row.card_id, detail)
    session.flush()


# Ending by itself, behind the switch


def wait_to_end(session: Session, rows: Sequence[StillLiveOnEbay]) -> None:
    """Called by card_leaving: these rows are ended once the save they belong to is done (see end_after_saving)."""
    session.info.setdefault(WAITING_TO_END, []).extend(row for row in rows if row.ebay_offer_id)


def end_after_saving(factory: sessionmaker[Session], ebay: EbayClient) -> None:
    """Every save made with ``factory`` ends, right after it, the listings its cards left behind, when the switch is
    on. A save that is rolled back ends nothing."""

    @event.listens_for(factory, "after_commit")
    def _after_commit(session: Session) -> None:
        rows = session.info.pop(WAITING_TO_END, [])
        row_ids = [row.id for row in rows if row.id is not None]
        if not row_ids:
            return
        # The sale is saved already. A failure here must not make it look as if it wasn't: the cards stay on the
        # "Still live on eBay" list either way, with Sabo's notice.
        try:
            with factory() as fresh:
                end_left_listings(fresh, ebay, row_ids)
                fresh.commit()
        except Exception:
            logger.exception("Could not end the eBay listings of cards that left: they stay on the list.")

    @event.listens_for(factory, "after_rollback")
    def _after_rollback(session: Session) -> None:
        session.info.pop(WAITING_TO_END, None)


def end_left_listings(session: Session, ebay: EbayClient, row_ids: Sequence[int]) -> None:
    """End each listing on eBay, when the switch is on and eBay is connected. Failures stay on the list with what went
    wrong, and one notice says which cards are still for sale on eBay."""
    if not auto_end_setting(session).on or ebay_account.connection(session, ebay) is None:
        return
    rows = [
        row
        for row in session.scalars(
            select(StillLiveOnEbay)
            .where(
                StillLiveOnEbay.id.in_(row_ids), StillLiveOnEbay.ended_at.is_(None), StillLiveOnEbay.ebay_offer_id != ""
            )
            .order_by(StillLiveOnEbay.id)
        )
        # A group with copies left is still Listed: its listing ends only when none are left (#231's rules). The row
        # stays for a person.
        if row.card.status != CardStatus.LISTED
    ]
    if not rows:
        return
    failed: list[tuple[str, str]] = []
    try:
        restore_pending.check_ebay_allowed(session)
        token = ebay_account.seller_token(session, ebay)
    except BookkeepingError as problem:  # held after a restore, or eBay refused the sign-in (an EbayError)
        failed = [(row.card.serial, _remember_problem(row, problem)) for row in rows]
    else:
        for row in rows:
            try:
                _end_on_ebay(ebay, token, row)
            except EbayError as problem:
                failed.append((row.card.serial, _remember_problem(row, problem)))
                continue
            _mark_ended(session, None, row)
    if failed:
        notifications.listings_not_ended(session, failed)
    session.flush()


def _remember_problem(row: StillLiveOnEbay, problem: Exception) -> str:
    words = str(problem)
    row.end_problem = words[:END_PROBLEM_LENGTH]
    return words
