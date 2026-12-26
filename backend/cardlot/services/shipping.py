"""The shipping watch (#153): sold cards that still have to go in the mail, until a partner clicks "Shipped". It only
notes who clicked and when: nothing is booked, and nothing goes to eBay or Whatnot.

What ships, by where it sold:
* eBay: every sale. CARDLOT first hears of one when its payout comes in, so its date is the payout's.
* Whatnot: every card sold in a show whose results are saved. A 2-for-1 is one row. CARDLOT doesn't know the buyers, so
  other cards that one person won are rows of their own.
* A sale we took ourselves (a DM, or one person outside a show): yes, unless it was paid in cash without shipping, which
  is handed over. Paid another way without shipping, the sale doesn't say, so it's listed with a note.
* Card shows, trades and cards someone else sold for us: never. A sale waiting for payment isn't a sale yet.
"""

from __future__ import annotations

import enum
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import (
    CardStatus,
    Channel,
    PayoutLine,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
    ShippingWatchStart,
    ShowResult,
    ShowStatus,
    User,
    WhatnotShow,
    WhatnotShowCard,
    utcnow,
)
from ..permissions import Permission, require
from . import selling_places
from .accounts import PaymentMethod
from .ebay_payouts import LABEL
from .sale_lookup import orders_refunded_in_full, waiting_item_ids

SHIPPED_SHOWN_DAYS = 7
CHANNEL_WORDS = {Channel.EBAY: "eBay", Channel.WHATNOT: "Whatnot", Channel.DIRECT: "DM or direct sale"}
NOTE_EBAY = "The date is the eBay payout's."
NOTE_EBAY_LABEL = "The date is the eBay payout's. A shipping label was bought on eBay."
NOTE_NO_SHIPPING = "No shipping was charged. If you handed it over, click Shipped to take it off."


class Kind(enum.StrEnum):
    """Where the shipped date is kept: on the sale, or on the Whatnot show's card, which has no sale row."""

    SALE = "sale"
    WHATNOT = "whatnot"


@dataclass(frozen=True)
class ShippingCard:
    serial: str
    description: str
    count: int = 1


@dataclass(frozen=True)
class Shipment:
    """One sale that goes out together. ``records`` are the rows that keep its shipped date."""

    kind: Kind
    id: int
    cards: list[ShippingCard]
    channel: str
    sold_date: date
    days_waiting: int
    note: str
    records: Sequence[Sale | WhatnotShowCard]

    @property
    def shipped_at(self) -> datetime | None:
        return self.records[0].shipped_at

    @property
    def shipped_by(self) -> str:
        user = self.records[0].shipped_by
        return (user.display_name or user.username) if user else ""


@dataclass(frozen=True)
class ShippingWatch:
    since: date | None
    to_ship: list[Shipment]
    shipped: list[Shipment]


def watch(session: Session, today: date) -> ShippingWatch:
    """What still has to ship, oldest first, and what was marked shipped in the last week, newest first."""
    week_ago = utcnow() - timedelta(days=SHIPPED_SHOWN_DAYS)
    recent = _shipments(session, today, shipped_since=week_ago)
    return ShippingWatch(
        since=_started_on(session),
        to_ship=_to_ship(session, today),
        shipped=sorted(recent, key=lambda shipment: shipment.shipped_at, reverse=True),
    )


def count_waiting(session: Session, today: date, days: int) -> int:
    """Cards, not sales, that have waited this many days or more: for Sabo's reminder."""
    late = [shipment for shipment in _to_ship(session, today) if shipment.days_waiting >= days]
    return sum(card.count for shipment in late for card in shipment.cards)


def mark_shipped(session: Session, user: User, kind: Kind, row_id: int, today: date) -> None:
    """The whole sale went in the mail. Any partner may say so."""
    require(user, "mark sales as shipped", Permission.SELL)
    shipment = _find(_to_ship(session, today), kind, row_id)
    if shipment is None:
        record = _record(session, kind, row_id)
        if record.shipped_at is not None:
            raise BookkeepingError("This sale is already marked as shipped.")
        raise BookkeepingError("This sale has nothing left to ship. Refresh the list.")
    now = utcnow()
    for record in shipment.records:
        record.shipped_at, record.shipped_by = now, user
    audit.log(session, user, "sale.shipped", kind.value, row_id, _words(shipment))
    session.flush()


def undo_shipped(session: Session, user: User, kind: Kind, row_id: int, today: date) -> None:
    """After a wrong click: the sale goes back on the list."""
    require(user, "mark sales as shipped", Permission.SELL)
    shipment = _find(watch(session, today).shipped, kind, row_id)
    if shipment is None:
        _record(session, kind, row_id)
        raise BookkeepingError(f"Only a sale marked as shipped in the last {SHIPPED_SHOWN_DAYS} days can go back.")
    for record in shipment.records:
        record.shipped_at = record.shipped_by = None
    audit.log(session, user, "sale.not_shipped", kind.value, row_id, _words(shipment))
    session.flush()


def _started_on(session: Session) -> date | None:
    return session.scalar(select(ShippingWatchStart.started_on))


def _to_ship(session: Session, today: date) -> list[Shipment]:
    waiting = _shipments(session, today, shipped_since=None)
    return sorted(waiting, key=lambda shipment: (shipment.sold_date, shipment.kind, shipment.id))


def _shipments(session: Session, today: date, shipped_since: datetime | None) -> list[Shipment]:
    """Not shipped yet, or with ``shipped_since`` those marked shipped from then on. Only sales dated from the day the
    watch started: that also leaves out old payouts that are brought in later."""
    start = _started_on(session)
    if start is None:
        return []
    return _from_sales(session, today, start, shipped_since) + _from_whatnot(session, today, start, shipped_since)


def _from_sales(session: Session, today: date, start: date, shipped_since: datetime | None) -> list[Shipment]:
    handed_over = (Sale.payment_method == PaymentMethod.SHOW_CASH.value) & (Sale.shipping_cents == 0)
    own_and_sent = selling_places.own_sales() & (Sale.channel != Channel.IN_PERSON) & ~handed_over
    sales = session.scalars(
        select(Sale)
        .where(
            Sale.sale_date >= start,
            or_(Sale.channel == Channel.EBAY, own_and_sent),
            Sale.shipped_at.is_(None) if shipped_since is None else Sale.shipped_at >= shipped_since,
        )
        .options(
            selectinload(Sale.items).joinedload(SaleItem.card),
            selectinload(Sale.pile_items),
            joinedload(Sale.shipped_by),
        )
    ).all()
    if not sales:
        return []
    places = selling_places.names(session)
    refunded = waiting_item_ids(session)
    refunded_orders = set(orders_refunded_in_full(session))
    orders = [sale.order_number for sale in sales if sale.order_number]
    labelled = set(
        session.scalars(
            select(PayoutLine.order_number).where(PayoutLine.kind == LABEL, PayoutLine.order_number.in_(orders))
        )
    )
    found = []
    for sale in sales:
        cards = [
            ShippingCard(item.card.serial, item.card.description)
            for item in sale.items
            if item.outcome == SaleItemOutcome.SOLD and item.id not in refunded
        ]
        cards += [
            _pile_card(pile)
            for pile in sale.pile_items
            if _pile_ships(pile) and sale.order_number not in refunded_orders
        ]
        if not cards:
            continue
        found.append(
            Shipment(
                kind=Kind.SALE,
                id=sale.id,
                cards=cards,
                channel=CHANNEL_WORDS.get(sale.channel) or places[sale.channel.value],
                sold_date=sale.sale_date,
                days_waiting=_days(sale.sale_date, today),
                note=_note(sale, sale.order_number in labelled),
                records=[sale],
            )
        )
    return found


def _from_whatnot(session: Session, today: date, start: date, shipped_since: datetime | None) -> list[Shipment]:
    shipped_at = WhatnotShowCard.shipped_at
    rows = session.scalars(
        select(WhatnotShowCard)
        .join(WhatnotShow)
        .where(
            WhatnotShow.show_date >= start,
            WhatnotShow.status == ShowStatus.DONE,
            WhatnotShowCard.result == ShowResult.SOLD,
            shipped_at.is_(None) if shipped_since is None else shipped_at >= shipped_since,
        )
        .options(
            joinedload(WhatnotShowCard.show),
            joinedload(WhatnotShowCard.card),
            joinedload(WhatnotShowCard.shipped_by),
        )
        .order_by(WhatnotShowCard.id)
    )
    together: dict[tuple[int, str, int], list[WhatnotShowCard]] = {}
    for row in rows:
        # A sold card that is no longer Sold came back or was written off.
        if row.card.status == CardStatus.SOLD and row.card.sold_channel == Channel.WHATNOT:
            key = (row.show_id, "card", row.id) if row.bundle is None else (row.show_id, "bundle", row.bundle)
            together.setdefault(key, []).append(row)
    return [
        Shipment(
            kind=Kind.WHATNOT,
            id=group[0].id,
            cards=[ShippingCard(row.card.serial, row.card.description) for row in group],
            channel=CHANNEL_WORDS[Channel.WHATNOT],
            sold_date=group[0].show.show_date,
            days_waiting=_days(group[0].show.show_date, today),
            note=group[0].show.name,
            records=group,
        )
        for group in together.values()
    ]


def _days(sold: date, today: date) -> int:
    return max(0, (today - sold).days)


def _note(sale: Sale, has_label: bool) -> str:
    if sale.channel == Channel.EBAY:
        return NOTE_EBAY_LABEL if has_label else NOTE_EBAY
    return "" if sale.shipping_cents else NOTE_NO_SHIPPING


def _pile_ships(pile: SalePileItem) -> bool:
    refunded_in_full = 0 < pile.price_cents <= pile.refunded_cents
    return pile.returned < pile.count and not refunded_in_full


def _pile_card(pile: SalePileItem) -> ShippingCard:
    left = pile.count - pile.returned
    return ShippingCard("", f"{left:,} x {pile.description or 'low-value cards'}", left)


def _find(shipments: list[Shipment], kind: Kind, row_id: int) -> Shipment | None:
    return next((each for each in shipments if each.kind == kind and each.id == row_id), None)


def _record(session: Session, kind: Kind, row_id: int) -> Sale | WhatnotShowCard:
    record = session.get(Sale if kind == Kind.SALE else WhatnotShowCard, row_id)
    if record is None:
        raise NotFound(f"There is no sale number {row_id} to ship.")
    return record


def _words(shipment: Shipment) -> str:
    """For History: "CL-000001 2023 TEST Rookie and 2 more, eBay"."""
    first = shipment.cards[0]
    more = f" and {len(shipment.cards) - 1} more" if len(shipment.cards) > 1 else ""
    return f"{first.serial} {first.description}".strip() + f"{more}, {shipment.channel}"
