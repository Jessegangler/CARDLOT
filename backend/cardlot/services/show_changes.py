"""Changing a sale, a buy or a trade of a card show after it was booked, also once the show is closed (#273, Part 3).

The old one is taken back and the correct one is booked in one save, on the show's date. If any part of it can't be
done, nothing has changed. The corrected one keeps the time of the first, and what it was before.
"""

from __future__ import annotations

import json
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, object_session

from .. import audit
from ..errors import BookkeepingError
from ..models import Card, CardPhoto, CardShow, CardShowBuy, CardShowSale, EntryStatus, User, as_utc, utcnow
from ..money import dollars
from ..permissions import Permission, require
from . import low_value_cards, show_posting
from .accounts import PaymentMethod, payment_name
from .card_shows import (
    bought_cards,
    count_again,
    sale_total_cents,
    standing_buys,
    standing_sales,
    take_back_buy,
    take_back_sale,
    traded_cards,
)
from .cards import next_serial
from .ledger import post_entry

# What the buy itself says about a card. Everything else on it was filled in later, and is kept.
SET_BY_THE_BUY = {"id", "description", "cost_cents", "group_count", "purchase_date", "lot"}
HOW_PAID = {PaymentMethod.SHOW_CASH: "cash", PaymentMethod.PAYPAL: "PayPal"}


@dataclass(frozen=True)
class KeptCard:
    """A bought card as it was: its serial, its details and its pictures."""

    description: str
    details: dict[str, Any]
    photos: list[dict[str, Any]]


def change(
    session: Session, user: User | None, show: CardShow, *, old_id: str, new_id: str, book: Callable[[], None]
) -> None:
    """Take back the one with ``old_id``, and let ``book`` book the one with ``new_id`` in its place."""
    if _standing(show, new_id) is not None:
        return  # Sent twice.
    old = _standing(show, old_id)
    if old is None:
        raise BookkeepingError("Someone else has changed or undone this one. Look at the list again.")
    was, at, changes = describe(old), time_of(old), json.loads(old.changes)
    booked = show_posting.is_booked(session, show)
    # Only one that is in the books already is replaced there. A draft waits for the OK, and so does its correction.
    was_posted = old.entry is not None and old.entry.status != EntryStatus.DRAFT
    kept: list[KeptCard] = []
    if isinstance(old, CardShowSale):
        total_before, cards_before = sale_total_cents(old), _cards_sold(old)
        take_back_sale(session, user, show, old)
    else:
        kept = _keep_cards(session, old)
        take_back_buy(session, user, show, old)
    book()
    low_value_cards.require_possible_pool(session)
    new = _standing(show, new_id)
    if new is None:
        raise BookkeepingError("Nothing was changed. Try again.")
    if isinstance(new, CardShowSale) and (sale_total_cents(new) < total_before or cards_before - _cards_sold(new)):
        require(user, "take cards or money off a sale", Permission.REFUND)
    if was_posted and new.entry is not None:
        post_entry(session, user, new.entry, at_show=True)
    if isinstance(new, CardShowBuy):
        _give_back(session, kept, [line.card for line in bought_cards(new)])
    who = (user.display_name or user.username) if user else ""
    new.created_at = at
    new.changes = json.dumps([*changes, {"at": utcnow().isoformat(), "by": who, "was": was}])
    count_again(session, user, show, booked=booked)
    audit.log(session, user, "card_show.change", "card_show", show.id, f"{show.name}: {was}. Now: {describe(new)}")
    session.flush()


def _cards_sold(sale: CardShowSale) -> Counter[int | None]:
    """How many of each card, with the ones from the low-value pile together."""
    sold: Counter[int | None] = Counter()
    for line in sale.lines:
        sold[line.card_id] += line.count
    return sold


def time_of(row: CardShowSale | CardShowBuy) -> datetime:
    """When it happened. A buy saved before its time was kept has the time of its entry."""
    return as_utc(row.created_at or row.entry.created_at)


def describe(row: CardShowSale | CardShowBuy) -> str:
    """In a few words, such as "Sold 50 x Low-value cards for $10.00, cash"."""
    if isinstance(row, CardShowSale):
        what = ", ".join(_counted(line.count, line.description) for line in row.lines)
        return f"Sold {what} for {dollars(sale_total_cents(row))}, {_how(row)}"
    if ours := traded_cards(row):
        gave = ", ".join(card.description for card in ours)
        got = ", ".join(line.description for line in bought_cards(row))
        cash = ""
        if row.price_cents or row.received_cents:
            who = "we paid" if row.price_cents else "they paid"
            cash = f", {who} {dollars(row.price_cents or row.received_cents)}"
        return f"Traded {gave} for {got}{cash}"
    got = ", ".join(line.description for line in bought_cards(row)) or _counted(row.pile_count or 1, row.description)
    return f"Bought {got} for {dollars(row.price_cents)}, {_how(row)}"


def _counted(count: int, what: str) -> str:
    return f"{count:,} x {what}" if count > 1 else what


def _how(row: CardShowSale | CardShowBuy) -> str:
    method = PaymentMethod(row.payment_method)
    return HOW_PAID.get(method) or payment_name(object_session(row), method)


def _standing(show: CardShow, client_id: str) -> CardShowSale | CardShowBuy | None:
    rows = [*standing_sales(show), *standing_buys(show)]
    return next((row for row in rows if row.client_id == client_id), None)


def _keep_cards(session: Session, row: CardShowBuy) -> list[KeptCard]:
    cards = [line.card for line in bought_cards(row)]
    details = [column.key for column in Card.__table__.columns if column.key not in SET_BY_THE_BUY]
    photos = session.scalars(select(CardPhoto).where(CardPhoto.card_id.in_([card.id for card in cards]))).all()
    return [
        KeptCard(
            card.description,
            {name: getattr(card, name) for name in details},
            [
                {"side": photo.side, "stored_name": photo.stored_name, "content_type": photo.content_type}
                for photo in photos
                if photo.card_id == card.id
            ],
        )
        for card in cards
    ]


def _give_back(session: Session, kept: list[KeptCard], cards: list[Card]) -> None:
    """A card that is still in the buy goes on as the card it was. One with another title is taken to be the one in the
    same place, whose title was corrected."""
    pairs: list[tuple[KeptCard, Card]] = []
    left, new = list(kept), list(cards)
    for card in cards:
        same = next((each for each in left if each.description == card.description), None)
        if same is not None:
            pairs.append((same, card))
            left.remove(same)
            new.remove(card)
    pairs += zip(left, new, strict=False)
    # A serial is on one card only, so every new card lets go of its own before the old ones are given back.
    for card in cards:
        card.serial = f"changing-{card.id}"
    session.flush()
    for old, card in pairs:
        for name, value in old.details.items():
            setattr(card, name, value)
        session.add_all(CardPhoto(card_id=card.id, **photo) for photo in old.photos)
    session.flush()
    for card in new[len(left) :]:
        card.serial = next_serial(session)
        session.flush()
