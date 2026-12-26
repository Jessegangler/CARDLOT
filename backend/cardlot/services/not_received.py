"""Buyers who tell eBay that a card never arrived (#318, part 3).

Every few hours CARDLOT asks eBay for these requests, which only reads. While one is open, the card says so and nothing
else changes: a late card often still turns up. Closed with a full refund, the card is marked Lost, as with "Damaged or
never came back" on its sale, and the claim to file shows on Home. Closed without one, the mark goes away.

eBay's request doesn't say whether it was refunded, so the order is asked. eBay lists only our own refunds there, but
``orderPaymentStatus`` also tells when eBay paid it. Marked Lost by itself only when there is no doubt which card it is:
one card of our own in the order. Else a person is asked. Answering the buyer and filing the claim stay a person's job.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..ebay import SCOPE_CLAIMS, SCOPE_ORDERS, EbayClient, EbayError, NotReceivedRequest
from ..errors import NotFound
from ..models import Card, Channel, NotReceived, NotReceivedState, Sale, SaleItem, SaleItemOutcome, User, utcnow
from ..permissions import Permission, require
from . import business, ebay_account, notifications, problems

# How far back requests are read. One stays open for weeks at most, and eBay has them for 18 months.
DAYS_BACK = 120
UNSETTLED = (NotReceivedState.OPEN, NotReceivedState.WAITING)
# eBay's words in an order: orderPaymentStatus, and paymentSummary.refunds[].refundStatus.
ALL_REFUNDED, PART_REFUNDED = "FULLY_REFUNDED", "PARTIALLY_REFUNDED"
REFUND_FAILED = "FAILED"


@dataclass(frozen=True)
class ShownCard:
    id: int
    serial: str
    description: str


@dataclass(frozen=True)
class Shown:
    inquiry_id: str
    order_id: str
    opened_on: date
    state: NotReceivedState
    cards: list[ShownCard]  # empty when CARDLOT doesn't know the order


def check(session: Session, ebay: EbayClient) -> None:
    token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_CLAIMS, SCOPE_ORDERS))
    requests = ebay.not_received_requests(token, datetime.now(UTC) - timedelta(days=DAYS_BACK))
    closed = []
    for request in requests:
        row = session.get(NotReceived, request.inquiry_id) or _new(session, request)
        if request.is_closed and row.state in UNSETTLED:
            closed.append(row)
    session.commit()  # nothing may hold the database while eBay is asked again
    failed: EbayError | None = None
    for row in closed:
        try:
            order = ebay.order(token, row.order_id) if row.order_id else {}
        except EbayError as error:  # one order eBay can't give must not hold up the others
            failed = error
            continue
        _close(session, row, order)
        session.commit()
    if failed:
        raise failed


def _new(session: Session, request: NotReceivedRequest) -> NotReceived:
    row = NotReceived(
        inquiry_id=request.inquiry_id,
        order_id=request.order_id,
        opened_at=request.opened_at,
        state=NotReceivedState.OPEN,
    )
    session.add(row)
    session.flush()
    if not request.is_closed:
        serials = ", ".join(card.serial for card in _cards(session, row.order_id))
        notifications.not_received(session, row.order_id, serials)
    return row


def _close(session: Session, row: NotReceived, order: dict[str, Any]) -> None:
    refunds = (order.get("paymentSummary") or {}).get("refunds") or []
    paid_back = order.get("orderPaymentStatus") or ""
    if paid_back not in (ALL_REFUNDED, PART_REFUNDED):
        still_coming = any(refund.get("refundStatus") != REFUND_FAILED for refund in refunds)
        row.state = NotReceivedState.WAITING if still_coming else NotReceivedState.ENDED
        return
    if not _cards(session, row.order_id):
        row.state = NotReceivedState.WAITING  # its payout, which books the sale, isn't in yet
        return
    item = _the_only_card(session, row.order_id, order) if paid_back == ALL_REFUNDED else None
    if item is None:
        if _sold_items(session, row.order_id):
            row.state = NotReceivedState.LOOK
            notifications.lost_in_the_mail(session, row.order_id, "")
        elif _is_booked(session, row.order_id):
            row.state = NotReceivedState.LOST  # a person has marked it already
        else:
            row.state = NotReceivedState.WAITING
        return
    problems.refunded_by_ebay(session, item)
    row.state = NotReceivedState.LOST
    notifications.lost_in_the_mail(session, row.order_id, item.card.serial)


def _the_only_card(session: Session, order_id: str, order: dict[str, Any]) -> SaleItem | None:
    """The sold card of an order with one card and nothing else, when it is ours."""
    lines = order.get("lineItems") or []
    if len(lines) != 1 or lines[0].get("quantity", 1) != 1:
        return None
    items = _items(session, order_id)
    if len(items) != 1 or items[0].outcome != SaleItemOutcome.SOLD or items[0].card.is_someone_elses:
        return None
    return items[0]


def _items(session: Session, order_id: str) -> list[SaleItem]:
    booked = select(SaleItem).join(Sale).where(Sale.order_number == order_id, Sale.channel == Channel.EBAY)
    return list(session.scalars(booked.order_by(SaleItem.id))) if order_id else []


def _sold_items(session: Session, order_id: str) -> list[SaleItem]:
    return [item for item in _items(session, order_id) if item.outcome == SaleItemOutcome.SOLD]


def _is_booked(session: Session, order_id: str) -> bool:
    return bool(_items(session, order_id))


def _cards(session: Session, order_id: str) -> list[Card]:
    """The cards of the order that the buyer should have. Before its payout: the ones it locked."""
    if not order_id:
        return []
    if items := _items(session, order_id):
        return [item.card for item in items if item.outcome == SaleItemOutcome.SOLD] or [items[0].card]
    return list(session.scalars(select(Card).where(Card.ebay_order_id == order_id).order_by(Card.id)))


def shown(session: Session) -> list[Shown]:
    """What still goes on, the oldest first. One a person had to look at goes away once no card of it is left."""
    rows = session.scalars(select(NotReceived).where(_goes_on()).order_by(NotReceived.opened_at))
    return [
        Shown(
            inquiry_id=row.inquiry_id,
            order_id=row.order_id,
            opened_on=_day(session, row),
            state=row.state,
            cards=[ShownCard(card.id, card.serial, card.description) for card in _cards(session, row.order_id)],
        )
        for row in rows
        if row.state != NotReceivedState.LOOK or _sold_items(session, row.order_id)
    ]


def _goes_on() -> ColumnElement[bool]:
    """One older than eBay is asked about can't change any more, so it isn't shown for ever."""
    still_read = NotReceived.opened_at >= utcnow() - timedelta(days=DAYS_BACK)
    return (NotReceived.state == NotReceivedState.LOOK) | (NotReceived.state.in_(UNSETTLED) & still_read)


def _day(session: Session, row: NotReceived) -> date:
    opened = row.opened_at if row.opened_at.tzinfo else row.opened_at.replace(tzinfo=UTC)  # SQLite drops the offset
    return us_time.local(business.clock(session), opened).date()


def opened_on(session: Session, card: Card) -> date | None:
    """The day its buyer said it hasn't arrived, while that goes on."""
    orders = select(Sale.order_number).join(SaleItem).where(SaleItem.card_id == card.id, Sale.channel == Channel.EBAY)
    sold = orders.where(SaleItem.outcome == SaleItemOutcome.SOLD)
    query = select(NotReceived).where(
        _goes_on(),
        NotReceived.order_id != "",
        NotReceived.order_id.in_(sold) | (NotReceived.order_id == card.ebay_order_id),
    )
    row = session.scalars(query.order_by(NotReceived.opened_at.desc())).first()
    return _day(session, row) if row else None


def done(session: Session, user: User, inquiry_id: str) -> None:
    """A person looked at a refunded order: nothing in it is lost, or they marked it themselves."""
    require(user, "settle a buyer's request", Permission.BULK_CHANGE)
    row = session.get(NotReceived, inquiry_id)
    if row is None or row.state != NotReceivedState.LOOK:
        raise NotFound("This request is settled already.")
    row.state = NotReceivedState.ENDED
    audit.log(session, user, "ebay.not_received_done", "ebay_not_received", 0, f"order {row.order_id}")
