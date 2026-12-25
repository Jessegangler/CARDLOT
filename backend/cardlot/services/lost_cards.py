"""Cards lost in the mail: the claim to file for each one, and putting a card back when it turns up after all.

Nothing here is booked. A loss that the books already count (a sale in the app, or a write-off) stays as it is there.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardStatus, EntrySource, JournalEntry, JournalLine, LostCard, LostCardClaim, User
from ..permissions import Permission, require
from . import business, trades
from .cards import load_card, sold_in_app

# eBay standard envelope: https://www.ebay.com/help/selling/shipping-items/setting-shipping-options/ebay-standard-envelope?id=5308
# The 90 days run from making the label. We count them from the day it shipped, which is the same day or a little later.
CLAIM_AFTER = timedelta(days=30)
CLAIM_WITHIN = timedelta(days=90)


@dataclass(frozen=True)
class LostCardRow:
    card_id: int
    serial: str
    description: str
    # The rest is None for a card that was lost before claims were tracked.
    claim: LostCardClaim | None
    owner: str | None
    shipped_on: date | None
    claim_from: date | None
    claim_by: date | None
    came_back_on: date | None


def lost_cards(session: Session) -> list[LostCardRow]:
    """Every card marked Lost, the first claim to run out at the top and those without a claim last. Someone else's card
    is Lost once it went back to its owner too, so it is only here when there is a claim for it."""
    found = session.execute(
        select(Card, LostCard)
        .outerjoin(LostCard, LostCard.card_id == Card.id)
        .where(Card.status == CardStatus.LOST)
        .order_by(LostCard.shipped_on.is_(None), LostCard.shipped_on, Card.id)
    )
    return [_row(card, tracked) for card, tracked in found if tracked or not card.is_someone_elses]


def _row(card: Card, tracked: LostCard | None) -> LostCardRow:
    return LostCardRow(
        card_id=card.id,
        serial=card.serial,
        description=card.description,
        claim=tracked.claim if tracked else None,
        owner=tracked.owner if tracked else None,
        shipped_on=tracked.shipped_on if tracked else None,
        claim_from=tracked.shipped_on + CLAIM_AFTER if tracked else None,
        claim_by=tracked.shipped_on + CLAIM_WITHIN if tracked else None,
        came_back_on=tracked.came_back_on if tracked else None,
    )


def mark_lost(session: Session, user: User, serial: str, shipped_on: date, owner: str = "") -> Card:
    """A card from the inventory sheet got lost on its way to the buyer. A sale in the app has its own button.
    ``owner`` files the claim."""
    require(user, "mark cards lost", Permission.BULK_CHANGE)
    card = session.scalars(select(Card).where(Card.serial == serial.strip().upper())).first()
    if card is None:
        raise NotFound(f"There is no card {serial.strip()}.")
    if trades.traded_out(session, card_id=card.id):
        raise BookkeepingError(f"{card.serial} was traded away, so there is no buyer to claim for.")
    if _is_booked_as_gone(session, card):
        raise BookkeepingError(
            f"{card.serial} was sold in CARDLOT. Find its sale further down and press 'Damaged or never came back'."
        )
    if card.status != CardStatus.SOLD:
        raise BookkeepingError(f"{card.serial} is not marked Sold, so it can't be lost on its way to a buyer.")
    if shipped_on > business.today(session):
        raise BookkeepingError("The day it shipped can't be in the future.")
    card.status = CardStatus.LOST
    track_claim(session, card, shipped_on, owner)
    audit.log(session, user, "card.lost", "card", card.id, f"{card.serial}, shipped {shipped_on}")
    return card


def track_claim(session: Session, card: Card, shipped_on: date, owner: str = "") -> None:
    claim = LostCardClaim.TO_FILE
    session.merge(LostCard(card_id=card.id, shipped_on=shipped_on, claim=claim, owner=owner, came_back_on=None))


def update_claim(
    session: Session,
    user: User,
    card_id: int,
    *,
    claim: LostCardClaim | None = None,
    shipped_on: date | None = None,
    owner: str | None = None,
) -> None:
    require(user, "update claims", Permission.BULK_CHANGE)
    tracked = session.get(LostCard, card_id)
    if tracked is None:
        raise NotFound("There is no claim for this card.")
    if claim:
        tracked.claim = claim
    if shipped_on:
        tracked.shipped_on = shipped_on
    if owner is not None:
        tracked.owner = owner
    said = f"{tracked.card.serial}, {tracked.claim.value}, shipped {tracked.shipped_on}"
    audit.log(session, user, "card.claim", "card", card_id, said)


def came_back(session: Session, user: User, card_id: int) -> Card:
    """The card is with us again: Listed when it has a listing date, else Hold, and there is nothing left to claim.

    When the books count it as gone, it stays Lost and only the day it came back is kept, because its cost has to go
    back to 1290 first."""
    require(user, "put cards back", Permission.BULK_CHANGE)
    card = load_card(session, card_id)
    if card.status != CardStatus.LOST:
        raise BookkeepingError(f"{card.serial} is not marked Lost.")
    if card.is_someone_elses:
        owner = card.consignment.contact.name
        raise BookkeepingError(
            f"{card.serial} belongs to {owner}, so it can't go in our stock. See Inventory › Consignment."
        )
    tracked = session.get(LostCard, card_id)
    today = business.today(session)
    if _is_booked_as_gone(session, card):
        if tracked is None:
            tracked = LostCard(card_id=card_id, shipped_on=today, claim=LostCardClaim.NOT_PAID)
            session.add(tracked)
        tracked.came_back_on = today
        said = f"{card.serial}, still counted as gone in the books"
    else:
        said = f"{card.serial}, {_forget_sheet_sale(card)}"
        card.status = CardStatus.LISTED if card.listed_date else CardStatus.HOLD
        if tracked:
            session.delete(tracked)
    audit.log(session, user, "card.came_back", "card", card_id, said)
    return card


def _forget_sheet_sale(card: Card) -> str:
    """The sale fell through. Left on the card, it would count again once the card sells to someone else. Returns what
    it was, for the history."""
    if card.sheet_sold_date is None:
        return "no sale on record"
    price, net = (
        "unknown" if cents is None else f"${cents / 100:.2f}"
        for cents in (card.sheet_sold_price_cents, card.sheet_sold_net_cents)
    )
    channel = card.sold_channel.value if card.sold_channel else "unknown"
    said = f"its sale of {card.sheet_sold_date} no longer counts: price {price}, after fees {net}, channel {channel}"
    card.sold_channel = card.sheet_sold_date = card.sheet_sold_price_cents = card.sheet_sold_net_cents = None
    return said


def _is_booked_as_gone(session: Session, card: Card) -> bool:
    written_off = (
        select(JournalLine.card_id)
        .join(JournalEntry)
        .where(JournalEntry.source == EntrySource.WRITE_OFF, JournalEntry.reversed_by_entry_id.is_(None))
    )
    either = Card.id.in_(sold_in_app()) | Card.id.in_(written_off.where(JournalLine.card_id.is_not(None)))
    if session.scalar(select(Card.id).where(Card.id == card.id, either)) is not None:
        return True
    return bool(trades.traded_out(session, card_id=card.id))
