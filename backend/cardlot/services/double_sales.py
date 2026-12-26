"""A card sold on eBay and another way, minutes apart (#231, step 4). We can't send it, so a person cancels the eBay
order and the buyer gets the money back.

CARDLOT finds it, tells everyone, and follows it until eBay says the buyer is refunded. Only a person's click cancels an
order (``cancel_on_ebay``), always with the reason out of stock, which is the true one: eBay forbids picking another to
avoid the mark against us. When that doesn't work, the person does it on eBay's own page and says so
(``say_cancelled``). Nothing here writes to a buyer.

The other sale stays as it is. The eBay order never becomes a sale and never takes a cost, and cancelling it touches no
card. Nothing about the buyer is kept, only the order's number, time and total.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..ebay import (
    CONNECTION_FAILED,
    HTTP_FORBIDDEN,
    NOT_APPROVED,
    SCOPE_CANCEL,
    SCOPE_ORDERS,
    EbayClient,
    EbayError,
)
from ..errors import BookkeepingError, NotFound
from ..models import (
    Card,
    CardShow,
    CardShowSale,
    CardShowSaleLine,
    CardStatus,
    Channel,
    DoubleSale,
    JournalEntry,
    Sale,
    SaleItem,
    ShowResult,
    ShowStatus,
    StillLiveOnEbay,
    User,
    WhatnotShow,
    WhatnotShowCard,
    utcnow,
)
from ..money import to_cents
from ..permissions import Permission, require
from . import ebay_account, ebay_payouts, restore_pending, selling_places
from .cards import SELLABLE_STATUSES
from .still_live import HOW_WORDS

logger = logging.getLogger(__name__)

# eBay's words in an order: cancelStatus.cancelState and paymentSummary.refunds[].refundStatus. Any other refund word
# counts as waiting, so "refunded" is never shown on a guess.
CANCELED, CANCEL_IN_PROGRESS = "CANCELED", "IN_PROGRESS"
REFUND_DONE, REFUND_FAILED, REFUND_WAITING = "REFUNDED", "FAILED", "PENDING"

REFUNDED, REFUND_TICKED, KEPT = "refunded", "refund_ticked", "kept"  # DoubleSale.outcome
# eBay took our cancellation, but its order may show it a little later. Until then that isn't a contradiction.
TIME_TO_SHOW_IT = timedelta(minutes=30)
PROBLEM_LENGTH = DoubleSale.cancel_problem.type.length
HTTP_SERVER_ERROR = 500
NOT_ALLOWED = (
    "eBay hasn't allowed CARDLOT to cancel orders yet. Cancel this one on eBay's page. For next time, the approver "
    "connects eBay again."
)
NO_ANSWER = "eBay didn't answer, so the order may or may not be cancelled. Look at it on eBay before you try again."
_cancelling = threading.Lock()  # one cancel at a time, however many people press the button

COUNT_CANCELS_FOR = timedelta(days=365)
WHERE_LENGTH = DoubleSale.where_sold.type.length

STATUS_WORDS = {
    CardStatus.AT_GRADER: "sent to grading",
    CardStatus.WITH_SELLER: "handed to someone who sells it for us",
    CardStatus.LOST: "lost, damaged or given back",
    CardStatus.GIVEN_AWAY: "given away",
    CardStatus.OPENED: "opened, and its cards were put in inventory",
}


@dataclass(frozen=True)
class Left:
    """How a card left us, as far as CARDLOT knows."""

    where: str
    at: datetime | None = None
    by: str = ""


@dataclass(frozen=True)
class Shown:
    id: int
    serial: str
    description: str
    where_sold: str
    sold_at: datetime | None
    sold_by: str
    order_id: str
    order_cents: int
    ordered_at: datetime | None
    other_cards: int  # in the same order: cancelling it cancels them too
    cancelled_at: datetime | None
    refund_failed: bool
    cancel_problem: str  # why CARDLOT's last try to cancel it failed
    can_tick_refund: bool  # eBay isn't working on a refund that CARDLOT can see, so a person may say it's done


# Finding it


def left_another_way(session: Session, card: Card) -> Left | None:
    """How the card left, or None when it can still be shipped. A sale at a show that is still open counts."""
    if card.status == CardStatus.SOLD:
        # Without a channel it was marked Sold in the inventory sheet, most likely for this very eBay sale.
        return None if card.sold_channel in (None, Channel.EBAY) else _sold(session, card)
    if card.status not in SELLABLE_STATUSES:
        return Left(STATUS_WORDS.get(card.status, card.status.value), *_last_left(session, card))
    waiting = _show_sale(session, card, CardShowSale.entry_id.is_(None), CardShow.closed_at.is_(None))
    marked = _whatnot_sale(session, card, WhatnotShow.status == ShowStatus.OPEN)
    if waiting or marked:
        return waiting or marked
    if card.ebay_order_id:
        return Left(f"sold on eBay already, in order {card.ebay_order_id}")
    return None


def _sold(session: Session, card: Card) -> Left:
    found = None
    if card.sold_channel == Channel.IN_PERSON:
        found = _show_sale(session, card)
    elif card.sold_channel == Channel.WHATNOT:
        found = _whatnot_sale(session, card)
    if found:
        return found
    words = HOW_WORDS.get(card.sold_channel.value) or selling_places.sold_at(session, card.sold_channel.value)
    entry = session.scalars(
        select(JournalEntry)
        .join(Sale, Sale.entry_id == JournalEntry.id)
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .where(SaleItem.card_id == card.id)
        .order_by(Sale.id.desc())
    ).first()
    if entry is not None:
        return Left(words, entry.created_at, _name(session, entry.created_by_id))
    return Left(words, *_last_left(session, card))


def _show_sale(session: Session, card: Card, *only: Any) -> Left | None:
    sale = session.scalars(
        select(CardShowSale)
        .join(CardShowSaleLine, CardShowSaleLine.sale_id == CardShowSale.id)
        .join(CardShow, CardShow.id == CardShowSale.show_id)
        .outerjoin(JournalEntry, JournalEntry.id == CardShowSale.entry_id)
        .where(CardShowSaleLine.card_id == card.id, JournalEntry.reversed_by_entry_id.is_(None), *only)
        .order_by(CardShowSale.id.desc())
    ).first()
    if sale is None:
        return None
    by = _name(session, sale.entry.created_by_id) if sale.entry else ""
    return Left(f"sold at {sale.show.name}", sale.created_at, by)


def _whatnot_sale(session: Session, card: Card, *only: Any) -> Left | None:
    row = session.scalars(
        select(WhatnotShowCard)
        .join(WhatnotShow, WhatnotShow.id == WhatnotShowCard.show_id)
        .where(
            WhatnotShowCard.card_id == card.id,
            or_(WhatnotShowCard.mark == ShowResult.SOLD, WhatnotShowCard.result == ShowResult.SOLD),
            *only,
        )
        .order_by(WhatnotShowCard.id.desc())
    ).first()
    return Left(f"sold on Whatnot, at {row.show.name}", row.marked_at) if row else None


def _last_left(session: Session, card: Card) -> tuple[datetime | None]:
    row = session.scalars(
        select(StillLiveOnEbay).where(StillLiveOnEbay.card_id == card.id).order_by(StillLiveOnEbay.id.desc())
    ).first()
    return (row.left_at if row else None,)


def _name(session: Session, user_id: int | None) -> str:
    user = session.get(User, user_id) if user_id else None
    return (user.display_name or user.username) if user else ""


def known(session: Session, card: Card, order_id: str) -> DoubleSale | None:
    return session.scalars(
        select(DoubleSale).where(DoubleSale.card_id == card.id, DoubleSale.ebay_order_id == order_id)
    ).first()


def already_booked(session: Session, order_id: str) -> bool:
    """A payout booked this order: it was shipped, and whatever happened to the card since is another story."""
    query = select(Sale.id).where(Sale.channel == Channel.EBAY, Sale.order_number == order_id)
    return session.scalars(query).first() is not None


def confirm_typed(session: Session, card: Card, order: dict[str, Any]) -> bool:
    """A person typed this double sale in, and now eBay has it: eBay's own number and figures take over."""
    typed = session.scalars(_unsettled(DoubleSale.card_id == card.id, DoubleSale.by_hand)).first()
    if typed is None:
        return False
    typed.by_hand, typed.ebay_order_id = False, order["orderId"]
    _fill_in(typed, order)
    session.flush()
    return True


def _fill_in(row: DoubleSale, order: dict[str, Any]) -> None:
    ordered = order.get("creationDate")
    row.order_cents = to_cents(((order.get("pricingSummary") or {}).get("total") or {}).get("value") or "0")
    row.ordered_at = datetime.fromisoformat(ordered.replace("Z", "+00:00")) if ordered else None
    row.other_cards = max(sum(line.get("quantity", 1) for line in order.get("lineItems", [])) - 1, 0)


def found(
    session: Session, card: Card, order: dict[str, Any], left: Left, user: User | None = None, by_hand: bool = False
) -> DoubleSale:
    """``by_hand``: a person typed the order's number in and eBay couldn't be asked, so nothing else is known."""
    row = DoubleSale(
        card=card,
        ebay_order_id=order["orderId"],
        by_hand=by_hand,
        where_sold=left.where[:WHERE_LENGTH],
        sold_at=left.at,
        sold_by=left.by,
    )
    _fill_in(row, order)
    session.add(row)
    audit.log(session, user, "card.sold_twice", "card", card.id, f"{card.serial}, order {row.ebay_order_id}")
    session.flush()
    return row


# What the screens show


def open_ones(session: Session) -> list[Shown]:
    """Every double sale nobody has settled, oldest first."""
    return [
        Shown(
            id=row.id,
            serial=row.card.serial,
            description=row.card.description,
            where_sold=row.where_sold,
            sold_at=row.sold_at,
            sold_by=row.sold_by,
            order_id=row.ebay_order_id,
            order_cents=row.order_cents,
            ordered_at=row.ordered_at,
            other_cards=row.other_cards,
            cancelled_at=row.cancelled_at,
            refund_failed=row.refund_state == REFUND_FAILED,
            cancel_problem=row.cancel_problem,
            can_tick_refund=row.cancelled_at is not None and row.refund_state != REFUND_WAITING,
        )
        for row in session.scalars(_unsettled())
    ]


def cancels_last_year(session: Session) -> int:
    """eBay orders cancelled because the card sold twice, in the last 12 months. Our own count, not eBay's."""
    query = select(func.count(func.distinct(DoubleSale.ebay_order_id)))
    return session.scalar(query.where(DoubleSale.cancelled_at >= utcnow() - COUNT_CANCELS_FOR))


def _unsettled(*only: Any):
    return select(DoubleSale).where(DoubleSale.settled_at.is_(None), *only).order_by(DoubleSale.id)


# Settling it: each of these is a person's click


def can_cancel(session: Session, ebay: EbayClient | None) -> bool:
    """Whether the button cancels on eBay. Whether eBay allows it is only known once it is tried."""
    return ebay is not None and ebay.can_cancel_orders and ebay_account.connection(session, ebay) is not None


def cancel_on_ebay(session: Session, ebay: EbayClient | None, user: User, row_id: int) -> None:
    """A person read what will happen and pressed yes: cancel the whole order on eBay, which refunds the buyer. Sent
    once and never retried. When it fails, the reason stays with the double sale for everyone to see."""
    require(user, "cancel eBay orders", Permission.REFUND)
    row = _load(session, row_id)
    if row.cancelled_at is not None:
        return  # Done already, maybe from another device.
    if not can_cancel(session, ebay):
        raise BookkeepingError("CARDLOT can't cancel on eBay now. Cancel the order on eBay's page.")
    restore_pending.check_ebay_allowed(session)
    if left_another_way(session, row.card) is None:
        raise BookkeepingError(f"{row.card.serial} is back in stock, so the eBay order can be sent. Keep it instead.")
    if not _cancelling.acquire(blocking=False):
        raise BookkeepingError("Someone is cancelling an eBay order right now. Wait a moment.")
    try:
        # A click that arrived while another one was cancelling read the order before that: look again, and save before
        # the next click gets in, so the same cancellation never goes twice.
        session.refresh(row)
        if row.cancelled_at is None and row.settled_at is None:
            _cancel(session, ebay, user, row)
            session.commit()
    finally:
        _cancelling.release()


def _cancel(session: Session, ebay: EbayClient, user: User, row: DoubleSale) -> None:
    order_id = row.ebay_order_id
    order = ask_ebay(session, ebay, order_id)
    if order is None:
        return _cancel_failed(
            session, user, row, "CARDLOT couldn't look at the order on eBay, so it cancelled nothing."
        )
    if _cancel_state(order) == CANCELED:
        _mark_cancelled(session, user, order_id)
        return _note_refund(session, order)
    if _cancel_state(order) == CANCEL_IN_PROGRESS:
        return _cancel_failed(session, user, row, "eBay already has a request to cancel this order. Answer it there.")
    try:
        token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_CANCEL,))
        cancellation_id = ebay.cancel_order(token, order_id)
    except EbayError as problem:
        # An error doesn't prove that nothing happened, so the order itself decides.
        order = ask_ebay(session, ebay, order_id)
        if order is None or _cancel_state(order) != CANCELED:
            return _cancel_failed(session, user, row, _why(problem))
        _mark_cancelled(session, user, order_id)
    else:
        # Asked before anything is saved: a slow answer must not keep a sale at the booth waiting for the database.
        order = ask_ebay(session, ebay, order_id)
        for each in _mark_cancelled(session, user, order_id, "double_sale.cancelled_on_ebay"):
            each.cancellation_id = cancellation_id
    if order is not None:
        _note_refund(session, order)


def _why(problem: EbayError) -> str:
    if problem.code == NOT_APPROVED or problem.status == HTTP_FORBIDDEN:
        return NOT_ALLOWED
    if problem.code == CONNECTION_FAILED or problem.status >= HTTP_SERVER_ERROR:
        return NO_ANSWER
    return str(problem)


def _cancel_failed(session: Session, user: User, row: DoubleSale, why: str) -> None:
    row.cancel_problem = why[:PROBLEM_LENGTH]
    detail = f"{row.card.serial}, order {row.ebay_order_id}. {row.cancel_problem}"
    audit.log(session, user, "double_sale.cancel_failed", "card", row.card_id, detail)


def say_cancelled(session: Session, ebay: EbayClient | None, user: User, row_id: int) -> None:
    """A person cancelled the order on eBay. When eBay can be asked, it has to agree; when it can't, the person's word
    counts and the next check looks again."""
    require(user, "settle double sales", Permission.REFUND)
    row = _load(session, row_id)
    if row.cancelled_at is not None:
        return  # Said already, maybe on another device.
    order = ask_ebay(session, ebay, row.ebay_order_id)
    if order is not None and _cancel_state(order) not in (CANCELED, CANCEL_IN_PROGRESS):
        raise BookkeepingError(
            f"eBay doesn't show order {row.ebay_order_id} as cancelled yet. Cancel it there, wait a moment, "
            "then try again."
        )
    _mark_cancelled(session, user, row.ebay_order_id)
    if order is not None:
        _note_refund(session, order)
    session.flush()


def say_refunded(session: Session, user: User, row_id: int) -> None:
    """A person saw the refund on eBay, for when CARDLOT can't ask eBay or eBay names no refund."""
    require(user, "settle double sales", Permission.REFUND)
    row = _load(session, row_id)
    if row.cancelled_at is None:
        raise BookkeepingError("Cancel the eBay order first.")
    if row.refund_state == REFUND_WAITING:
        raise BookkeepingError("eBay is still working on the refund. This goes away by itself once it is done.")
    for each in session.scalars(_unsettled(DoubleSale.ebay_order_id == row.ebay_order_id)):
        _settle(session, user, each, REFUND_TICKED)
    session.flush()


def keep_ebay_order(session: Session, user: User, row_id: int) -> None:
    """The card is still in our hands and the other sale is undone: the eBay order takes it after all."""
    require(user, "settle double sales", Permission.LIST_ON_EBAY)
    row = _load(session, row_id)
    if row.cancelled_at is not None:
        raise BookkeepingError("The eBay order is already cancelled, and that can't be taken back.")
    left = left_another_way(session, row.card)
    if left is not None:
        raise BookkeepingError(
            f"CARDLOT still says {row.card.serial} was {left.where}. Undo that first, then keep the eBay order."
        )
    keep_for_order(session, user, row)
    session.flush()


def keep_for_order(session: Session, user: User | None, row: DoubleSale) -> None:
    """Lock the card for its eBay order until the payout books it, as for any eBay sale (step 3)."""
    row.card.ebay_order_id = row.ebay_order_id
    _settle(session, user, row, KEPT)


def _load(session: Session, row_id: int) -> DoubleSale:
    row = session.get(DoubleSale, row_id)
    if row is None:
        raise NotFound(f"There is no double sale {row_id}.")
    if row.settled_at is not None:
        raise BookkeepingError(f"{row.card.serial} is already settled.")
    return row


def _settle(session: Session, user: User | None, row: DoubleSale, outcome: str) -> None:
    row.settled_at, row.settled_by_id, row.outcome = utcnow(), user.id if user else None, outcome
    detail = f"{row.card.serial}, order {row.ebay_order_id}"
    audit.log(session, user, f"double_sale.{outcome}", "card", row.card_id, detail)


def _mark_cancelled(
    session: Session, user: User | None, order_id: str, action: str = "double_sale.cancelled"
) -> list[DoubleSale]:
    """eBay cancels a whole order, so every card of it that sold twice. No card and no sale changes."""
    rows = list(session.scalars(_unsettled(DoubleSale.ebay_order_id == order_id, DoubleSale.cancelled_at.is_(None))))
    for row in rows:
        row.cancelled_at, row.cancelled_by_id, row.cancel_problem = utcnow(), user.id if user else None, ""
        audit.log(session, user, action, "card", row.card_id, f"{row.card.serial}, order {order_id}")
    if rows:
        session.flush()
        ebay_payouts.accept_cancelled_order(session, order_id)
    return rows


# What eBay says


def note_cancelled_on_ebay(session: Session, order_id: str) -> None:
    """The order check saw that this order is cancelled, maybe without anyone saying so in CARDLOT."""
    _mark_cancelled(session, None, order_id)


def check_refunds(session: Session, ebay: EbayClient, token: str) -> None:
    """Look up each cancelled order that isn't settled yet. Only getOrder says whether a refund went through."""
    order_ids = dict.fromkeys(row.ebay_order_id for row in session.scalars(_unsettled(_IS_CANCELLED)))
    orders = {}
    for order_id in order_ids:
        try:
            orders[order_id] = ebay.order(token, order_id)
        except EbayError as problem:
            logger.warning("Could not check the refund of an eBay order: %s", problem)
            break
    for order_id, order in orders.items():
        if _cancel_state(order) in (CANCELED, CANCEL_IN_PROGRESS):
            _note_refund(session, order)
        else:
            _not_cancelled_after_all(session, order_id)


_IS_CANCELLED = DoubleSale.cancelled_at.is_not(None)


def _not_cancelled_after_all(session: Session, order_id: str) -> None:
    """Someone said it was cancelled while eBay couldn't be asked, but it isn't: the alert asks for it again. So it does
    when eBay took our cancellation and its order still doesn't show it after TIME_TO_SHOW_IT."""
    is_late = or_(DoubleSale.cancellation_id == "", DoubleSale.cancelled_at < utcnow() - TIME_TO_SHOW_IT)
    for row in session.scalars(_unsettled(DoubleSale.ebay_order_id == order_id, is_late)):
        if row.cancellation_id:
            row.cancel_problem = "eBay took the cancellation, but the order still isn't cancelled. Look at it on eBay."
        row.cancellation_id = ""
        row.cancelled_at = row.cancelled_by_id = None
        row.refund_state = ""
        audit.log(
            session, None, "double_sale.not_cancelled", "card", row.card_id, f"{row.card.serial}, order {order_id}"
        )


def _note_refund(session: Session, order: dict[str, Any]) -> None:
    state = _refund_state(order)
    for row in session.scalars(_unsettled(DoubleSale.ebay_order_id == order["orderId"])):
        row.refund_state = state
        if state == REFUND_DONE:
            _settle(session, None, row, REFUNDED)


def _refund_state(order: dict[str, Any]) -> str:
    """ "" when eBay names no refund. One that failed counts until eBay no longer says so: someone has to retry it."""
    states = [refund.get("refundStatus") for refund in (order.get("paymentSummary") or {}).get("refunds") or []]
    if not states:
        return ""
    if REFUND_FAILED in states:
        return REFUND_FAILED
    return REFUND_DONE if set(states) == {REFUND_DONE} else REFUND_WAITING


def _cancel_state(order: dict[str, Any]) -> str:
    return (order.get("cancelStatus") or {}).get("cancelState") or ""


def ask_ebay(session: Session, ebay: EbayClient | None, order_id: str) -> dict[str, Any] | None:
    if ebay is None or ebay_account.connection(session, ebay) is None:
        return None
    try:
        token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_ORDERS,))
        return ebay.order(token, order_id)
    except EbayError as problem:
        logger.warning("Could not ask eBay about an order: %s", problem)
        return None
