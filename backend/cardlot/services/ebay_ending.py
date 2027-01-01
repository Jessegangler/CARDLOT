"""Ending an eBay listing from CARDLOT (#231, step 2), for a card that left us another way while it was Listed.

A person clicks "End the listing" on the "Still live on eBay" list. Only when Jesse turned on the switch "End a listing
by itself when its card is sold somewhere else" does CARDLOT end one without a click (.claude/skills/ebay):
right after the save in which the card left, so a sale that fails to save never ends a listing. What fails is tried
again at every regular check (step 5).

Ending is eBay's withdrawOffer, then a look at the offer to check that the listing really ended. Only listings CARDLOT
made have an offer; one made on eBay by hand stays on the list for a person to end there and tick off. Every call goes
through the eBay client, which keeps to eBay's call limits (ebay_limits.py).
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import event, select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..db import start_transaction
from ..ebay import EbayClient, EbayError
from ..ebay_limits import SLOW_DOWN
from ..errors import BookkeepingError, NotFound
from ..models import (
    Card,
    CardStatus,
    Channel,
    EbayAutoEnd,
    EbayListing,
    ShowStatus,
    StillLiveOnEbay,
    User,
    WhatnotShow,
    WhatnotShowCard,
    utcnow,
)
from ..permissions import Permission, require
from . import ebay_account, ebay_health, ebay_quantities, ebay_terms, restore_pending

logger = logging.getLogger(__name__)

SWITCH_WORDS = "End a listing by itself when its card is sold somewhere else"
# Where card_leaving leaves the rows to end once the save is done, in the session's own ``info``.
WAITING_TO_END = "ebay_listings_to_end"
NOT_ENDED = "NOT_ENDED"
END_PROBLEM_LENGTH = StillLiveOnEbay.end_problem.type.length
END_CODE_LENGTH = StillLiveOnEbay.end_code.type.length
# eBay's answers that mean it refused this request itself (4xx), as opposed to not being reached or failing.
HTTP_REFUSED_FIRST, HTTP_REFUSED_LAST = 400, 499
HTTP_NOT_FOUND = 404
SOLD_ON_EBAY = "SOLD_ON_EBAY"
# An auction that someone bid on has eBay's own rules (#477): ending it takes a valid reason, can cost a fee, and isn't
# possible in the last 12 hours. https://www.ebay.com/help/selling/listings/creating-managing-listings/ending-listing?id=4146
HAS_BIDS = "HAS_BIDS"
BIDS_UNKNOWN = "BIDS_UNKNOWN"
# What eBay says about a published offer that nobody can buy from any more.
LISTING_OVER = ("ENDED", "EBAY_ENDED", "OUT_OF_STOCK")
MADE_BY_HAND = (
    "This listing was made on eBay by hand, so CARDLOT can't end it. On eBay: More actions, End listing. "
    "Then tick it here."
)
END_BY_HAND = "On eBay: More actions, End listing. Then tick the card in your inventory, and set it to Hold."
NOT_CONNECTED = "eBay is not connected. On eBay: More actions, End listing. Then tick it here."


@dataclass(frozen=True)
class AutoEndSetting:
    on: bool
    changed_at: datetime | None
    changed_by: str  # a username, or "" when nobody has changed it yet


def is_live_offer(offer: dict[str, Any]) -> bool:
    """A published offer whose listing is for sale now, or will be at the time it was given to start."""
    listing = offer.get("listing") or {}
    return (
        offer.get("status") == "PUBLISHED"
        and bool(listing.get("listingId"))
        and listing.get("listingStatus") not in LISTING_OVER
    )


# The switch


def auto_end_setting(session: Session) -> AutoEndSetting:
    row = session.scalars(select(EbayAutoEnd)).first()
    if row is None:
        return AutoEndSetting(on=False, changed_at=None, changed_by="")
    return AutoEndSetting(row.is_on, row.changed_at, row.changed_by.username if row.changed_by else "")


def set_auto_end(session: Session, user: User, on: bool) -> AutoEndSetting:
    """Only the approver (Jesse) may change it. Shows in History."""
    require(user, f'change "{SWITCH_WORDS}"', Permission.BUSINESS)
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
    require(user, "end eBay listings", Permission.LIST_ON_EBAY)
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
    _end_or_lower(session, ebay, ebay_account.seller_token(session, ebay), user, row)


def end_for_card(session: Session, ebay: EbayClient | None, user: User, card: Card) -> None:
    """A person takes a card that is still here off eBay: all of a group, the whole lot, or only this card out of a
    "pick your card" listing. Nothing changes here until eBay says that it is over."""
    require(user, "end eBay listings", Permission.LIST_ON_EBAY)
    if card.status != CardStatus.LISTED:
        raise BookkeepingError(f"{card.serial} isn't listed.")
    if ebay is None or ebay_account.connection(session, ebay) is None:
        raise BookkeepingError(f"eBay is not connected. {END_BY_HAND}")
    if not card.ebay_offer_id:
        raise BookkeepingError(f"This listing was made on eBay by hand, so CARDLOT can't end it. {END_BY_HAND}")
    restore_pending.check_ebay_allowed(session)
    token = ebay_account.seller_token(session, ebay)
    row = StillLiveOnEbay(
        card_id=card.id,
        card=card,
        how=Channel.NONE.value,
        ebay_item_id=card.ebay_item_id,
        ebay_offer_id=card.ebay_offer_id,
    )
    listing = ebay_terms.of_item(session, card.ebay_item_id)
    sold_known = _sold_known(session, row, ebay_quantities.listing_of_group(session, card))
    is_last = not others_in(session, row)
    session.commit()  # nothing may hold the database while eBay is slow
    try:
        if listing is not None and listing.kind == ebay_terms.Kind.CHOICES:
            _take_out_on_ebay(ebay, token, row, listing.group_key, is_last=is_last)
        else:
            _end_on_ebay(ebay, token, row, sold_known)
    except EbayError as problem:
        if problem.code == SOLD_ON_EBAY:  # it is still here, so nothing sold twice
            raise BookkeepingError(
                f"eBay says {card.serial} has already sold there. CARDLOT marks it when its order comes in."
            ) from problem
        raise
    start_transaction(session)
    session.refresh(card)
    waiting = session.scalars(_on_the_list(card)).first()  # it left while eBay was slow
    if waiting is None:
        session.add(row)
    if card.status == CardStatus.LISTED and not card.ebay_order_id:
        card.status, card.listed_date = CardStatus.HOLD, None
        card.ebay_item_id = card.ebay_offer_id = ""  # so its page offers to sell it again
    _mark_ended(session, user, waiting or row)


def _end_or_lower(session: Session, ebay: EbayClient, token: str, user: User | None, row: StillLiveOnEbay) -> None:
    """Of a group with cards left, only the number on eBay goes down, and out of a listing with a choice only this card
    goes; anything else ends."""
    several = ebay_terms.of_item(session, row.ebay_item_id) if row.ebay_item_id else None
    if several is not None and several.kind == ebay_terms.Kind.CHOICES:
        _take_out_on_ebay(ebay, token, row, several.group_key, is_last=not others_in(session, row))
        _mark_ended(session, user, row)
        return
    listing = group_going_on(session, row.card)
    if listing is not None:
        session.commit()  # nothing may hold the database while eBay is slow
        offer = ebay.offer(token, row.ebay_offer_id)
        card = row.card
        if send_number(session, ebay, token, card, listing, offer):
            audit.log(session, user, "ebay.quantity_checked", "card", card.id, card.serial)
            return
        session.commit()
        now = _as_it_is_now(session, row)
        if now is None:
            return  # the last copy left meanwhile, and that put the card on the list again
        row = now
    _end_on_ebay(ebay, token, row, _sold_known(session, row, listing))
    _mark_ended(session, user, row)


def others_in(session: Session, row: StillLiveOnEbay) -> list[Card]:
    """The other cards in the same listing that are still for sale."""
    if not row.ebay_item_id:
        return []
    query = select(Card).where(
        Card.ebay_item_id == row.ebay_item_id,
        Card.id != row.card_id,
        Card.status == CardStatus.LISTED,
        Card.ebay_order_id == "",
    )
    return list(session.scalars(query.order_by(Card.serial)))


def _take_out_on_ebay(ebay: EbayClient, token: str, row: StillLiveOnEbay, group_key: str, is_last: bool) -> None:
    """Take a card out of its "pick your card" listing, or end that when it was the last. Then check that it is gone."""
    before = _offer_if_there(ebay, token, row)
    _check_not_sold(before, row, 0)
    if not is_live_offer(before):
        return
    if is_last:
        ebay.withdraw_item_group(token, group_key)
    else:
        ebay.delete_offer(token, row.ebay_offer_id)  # eBay refuses when it just sold
    _check_ended(_offer_if_there(ebay, token, row), row, 0)


def _offer_if_there(ebay: EbayClient, token: str, row: StillLiveOnEbay) -> dict[str, Any]:
    """Empty when eBay has no such offer any more."""
    try:
        return ebay.offer(token, row.ebay_offer_id)
    except EbayError as refused:
        if refused.status == HTTP_NOT_FOUND:
            return {}
        raise


def _on_the_list(card: Card):
    return select(StillLiveOnEbay).where(StillLiveOnEbay.card_id == card.id, StillLiveOnEbay.ended_at.is_(None))


def _as_it_is_now(session: Session, row: StillLiveOnEbay) -> StillLiveOnEbay | None:
    """None when it is off the list: someone else dealt with it while eBay was slow."""
    return session.scalars(
        _on_the_list(row.card).where(StillLiveOnEbay.id == row.id).execution_options(populate_existing=True)
    ).first()


def send_number(
    session: Session,
    ebay: EbayClient,
    token: str,
    card: Card,
    listing: EbayListing,
    offer: dict[str, Any],
    changed: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
) -> int:
    """Tell eBay how many of a group it may still sell, and give that number back. 0: none, so the listing has to end.
    ``changed`` makes the offer to send from the one eBay has, when something else changes too, such as the price.

    Copies can sell while eBay is slow, and two requests can send a number at the same time. So after every answer this
    looks here again, until what it sent is still right: whoever is answered last has looked last. The card comes off
    the list in the same write transaction as that look, and the caller commits it."""
    has_to_send = changed is not None
    while True:
        left = _left_now(session, card, listing, offer)
        if not left:
            return 0
        if left == offer["availableQuantity"] and not has_to_send:
            break
        session.commit()
        sent = {**(changed or ebay_terms.to_send_back)(offer), "availableQuantity": left}
        try:
            ebay.update_offer(token, offer["offerId"], sent)
        except EbayError:
            _may_be_offered(session, card, listing, left)
            raise
        if _left_now(session, card, listing, {**offer, "availableQuantity": left}) == left:
            break
        _may_be_offered(session, card, listing, left)
        offer, has_to_send = ebay.offer(token, offer["offerId"]), True
    for waiting in session.scalars(_on_the_list(card)):
        session.delete(waiting)  # its listing goes on, so nothing waits to be ended
    ebay_health.keep_notice(session)
    return left


def _left_now(session: Session, card: Card, listing: EbayListing, offer: dict[str, Any]) -> int:
    """How many eBay may still sell of what it offers, with the listing's own number kept up to date."""
    start_transaction(session)  # nothing can sell between this look and the save
    session.refresh(card)
    session.refresh(listing)
    offered = offer["availableQuantity"] if is_live_offer(offer) else 0
    listing.quantity = offered + max(listing.sold_seen, ebay_terms.sold_count(offer))
    session.flush()
    if not offered or _has_left(session, card):
        return 0
    return ebay_quantities.still_to_sell(session, card, listing, offer)


def _may_be_offered(session: Session, card: Card, listing: EbayListing, number: int) -> None:
    """This many may be for sale on eBay now. Another request may have sent fewer and taken the card off the list before
    this number landed, so when it is too many, the card goes on the list again until it is put right."""
    start_transaction(session)
    session.refresh(card)
    session.refresh(listing)
    listing.quantity = max(listing.quantity, number + listing.sold_seen)
    too_many = ebay_terms.for_sale(listing) > ebay_quantities.copies_left(session, card)
    if too_many and not _has_left(session, card) and session.scalars(_on_the_list(card)).first() is None:
        session.add(
            StillLiveOnEbay(
                card_id=card.id,
                how=Channel.NONE.value,
                ebay_item_id=card.ebay_item_id,
                ebay_offer_id=card.ebay_offer_id,
            )
        )
    session.commit()


def group_going_on(session: Session, card: Card) -> EbayListing | None:
    """The listing of a group that still has cards to sell on eBay."""
    return None if _has_left(session, card) else ebay_quantities.listing_of_group(session, card)


def _sold_known(session: Session, row: StillLiveOnEbay, group: EbayListing | None) -> int:
    """How many of this listing eBay can have sold without one being sold twice: those CARDLOT knows of, and of a
    ``group`` that goes on, the copies that are still here for a buyer."""
    if group is not None and not _has_left(session, row.card):
        return group.sold_seen + ebay_quantities.copies_left(session, row.card)
    listing = ebay_terms.of_item(session, row.ebay_item_id) if row.ebay_item_id else None
    return listing.sold_seen if listing else 0


def _end_on_ebay(ebay: EbayClient, token: str, row: StillLiveOnEbay, sold_known: int) -> None:
    """Withdraw the offer, then check with eBay that its listing is no longer for sale. Never an auction with bids."""
    before = ebay.offer(token, row.ebay_offer_id)
    if ebay_terms.is_auction_offer(before):
        if not is_live_offer(before):  # over already, so nothing to withdraw
            _check_ended(before, row, sold_known)
            return
        _check_no_bids(ebay, before, row)
    try:
        ebay.withdraw_offer(token, row.ebay_offer_id)
    except EbayError as refused:
        # eBay refuses to withdraw an offer whose listing already ended, so a refusal is checked against the offer.
        # Not reached, slowed down, or eBay's own failure: nothing is known, so it stays a failure.
        if refused.code == SLOW_DOWN or not HTTP_REFUSED_FIRST <= refused.status <= HTTP_REFUSED_LAST:
            raise
        _check_ended(ebay.offer(token, row.ebay_offer_id), row, sold_known, refused)
        return
    _check_ended(ebay.offer(token, row.ebay_offer_id), row, sold_known)


def _check_no_bids(ebay: EbayClient, offer: dict[str, Any], row: StillLiveOnEbay) -> None:
    start = offer.get("listingStartDate")
    if start and datetime.fromisoformat(start.replace("Z", "+00:00")) > utcnow():
        return  # it hasn't started, so nobody could bid, and eBay doesn't show it yet
    try:
        has_bids = ebay.has_bids(offer["listing"]["listingId"])
    except EbayError as problem:
        if problem.code == SLOW_DOWN:
            raise
        has_bids = None
    if has_bids is None:
        raise EbayError(
            BIDS_UNKNOWN,
            f"{row.card.serial} is in an auction, and eBay didn't say whether it has bids, so CARDLOT didn't end it. "
            "Look at it on eBay.",
        )
    if has_bids:
        raise EbayError(
            HAS_BIDS,
            f"The auction of {row.card.serial} has bids, so CARDLOT doesn't end it. On eBay you can cancel the bids "
            "and end it while 12 hours or more are left. After that the highest bidder wins it. eBay may charge a fee.",
        )


def _check_ended(
    offer: dict[str, Any], row: StillLiveOnEbay, sold_known: int, refused: EbayError | None = None
) -> None:
    _check_not_sold(offer, row, sold_known)
    if is_live_offer(offer):
        if refused is not None:
            raise refused
        raise EbayError(NOT_ENDED, f"eBay still shows the listing for {row.card.serial} for sale. End it on eBay.")


def _check_not_sold(offer: dict[str, Any], row: StillLiveOnEbay, sold_known: int) -> None:
    if ebay_terms.sold_count(offer) > sold_known:
        raise EbayError(
            SOLD_ON_EBAY,
            f"eBay says the listing for {row.card.serial} has already sold there, so the card may have sold twice. "
            "Check its eBay orders now.",
        )


def _mark_ended(session: Session, user: User | None, row: StillLiveOnEbay) -> None:
    """``user`` is None when CARDLOT ended it by itself; History then says CARDLOT did it."""
    row.ended_at, row.ended_by_id = utcnow(), user.id if user else None
    row.end_problem, row.end_code, row.end_failing_since = "", "", None
    detail = f"{row.card.serial}, item {row.ebay_item_id}" if row.ebay_item_id else row.card.serial
    audit.log(session, user, "ebay.listing_ended", "card", row.card_id, detail)
    free_the_rest(session, row)
    ebay_health.keep_notice(session)


def free_the_rest(session: Session, row: StillLiveOnEbay) -> None:
    """A lot ended because one of its cards left: the others aren't for sale on eBay any more, so they are on Hold."""
    listing = ebay_terms.of_item(session, row.ebay_item_id) if row.ebay_item_id else None
    if listing is None or listing.kind != ebay_terms.Kind.LOT:
        return
    for card in others_in(session, row):
        card.status, card.listed_date = CardStatus.HOLD, None
        card.ebay_item_id = card.ebay_offer_id = ""
        audit.log(session, None, "ebay.lot_ended", "card", card.id, f"{card.serial}, item {row.ebay_item_id}")


# Ending by itself, behind the switch


def wait_to_end(session: Session, rows: Sequence[StillLiveOnEbay]) -> None:
    """Called by card_leaving: these rows are ended once the save they belong to is done (see end_after_saving)."""
    session.info.setdefault(WAITING_TO_END, []).extend(rows)


def end_after_saving(factory: sessionmaker[Session], ebay_now: Callable[[], EbayClient | None]) -> None:
    """Every save made with ``factory`` ends, right after it, the listings its cards left behind, when the switch is
    on. A save that is rolled back ends nothing. ``ebay_now`` gives the client in use, which can change while CARDLOT is
    open (#440)."""

    @event.listens_for(factory, "after_commit")
    def _after_commit(session: Session) -> None:
        rows = session.info.pop(WAITING_TO_END, [])
        ebay = ebay_now()
        if not rows or ebay is None:
            return
        ebay_health.look_now.set()  # eBay may have sold one of them a moment ago
        row_ids = [row.id for row in rows if row.id is not None and row.ebay_offer_id]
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
    wrong, and one notice says which cards are still for sale on eBay. Each is saved before eBay is asked about the
    next, so a slow answer never keeps a sale at the booth waiting for the database."""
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
        if _has_left(session, row.card) or group_going_on(session, row.card)
    ]
    if not rows:
        return
    problems: list[tuple[StillLiveOnEbay, Exception]] = []
    try:
        restore_pending.check_ebay_allowed(session)
        token = ebay_account.seller_token(session, ebay)
    except BookkeepingError as problem:  # held after a restore, or eBay refused the sign-in (an EbayError)
        problems = [(row, problem) for row in rows]
    else:
        for row in rows:
            try:
                _end_or_lower(session, ebay, token, None, row)
                session.commit()  # eBay did it, and the next answer may be slow
            except EbayError as problem:
                problems.append((row, problem))
    for row, problem in problems:
        now = _as_it_is_now(session, row)
        if now is not None:
            _remember_problem(now, problem)
    ebay_health.keep_notice(session)


def retry_endings(session: Session, ebay: EbayClient) -> None:
    """Try again what should have ended since the switch was turned on: eBay was down, the sign-in had ended, or
    CARDLOT was closed. A listing that sold on eBay has nothing left to end, and an auction with bids runs to its end
    unless a person ends it: asking eBay again and again would only use up its calls."""
    setting = auto_end_setting(session)
    if not setting.on:
        return
    row_ids = session.scalars(
        select(StillLiveOnEbay.id).where(
            StillLiveOnEbay.ended_at.is_(None),
            StillLiveOnEbay.ebay_offer_id != "",
            StillLiveOnEbay.end_code.not_in((SOLD_ON_EBAY, HAS_BIDS)),
            StillLiveOnEbay.left_at >= setting.changed_at,
        )
    ).all()
    end_left_listings(session, ebay, row_ids)


def _has_left(session: Session, card: Card) -> bool:
    """Nothing of it is left to sell on eBay. A group with copies left stays Listed, and so does its listing (#231's
    rules). A card on a Whatnot show's list stays Listed too, but there it could sell twice in the middle
    of the stream."""
    return card.status != CardStatus.LISTED or on_open_whatnot_show(session, card)


def on_open_whatnot_show(session: Session, card: Card) -> bool:
    query = (
        select(WhatnotShowCard.id)
        .join(WhatnotShow, WhatnotShow.id == WhatnotShowCard.show_id)
        .where(WhatnotShowCard.card_id == card.id, WhatnotShow.status == ShowStatus.OPEN)
    )
    return session.scalars(query).first() is not None


def listing_is_over(session: Session, card: Card) -> bool:
    """For a card that comes back to us: its listing was ended when it left, so it isn't Listed any more."""
    query = select(StillLiveOnEbay).where(StillLiveOnEbay.card_id == card.id).order_by(StillLiveOnEbay.id.desc())
    row = session.scalars(query).first()
    return row is not None and row.ended_at is not None


def _remember_problem(row: StillLiveOnEbay, problem: Exception) -> None:
    row.end_problem = str(problem)[:END_PROBLEM_LENGTH]
    row.end_code = getattr(problem, "code", "")[:END_CODE_LENGTH]
    row.end_failing_since = row.end_failing_since or utcnow()
