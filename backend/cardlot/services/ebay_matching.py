"""Which cards an eBay sale was for (#476), the same for an order and for a line of a payout file.

The Custom Label says it best: the serial of the card, or for a lot the serial of every card in it, such as
"CL-000001, CL-000002". Without one there is eBay's item number, which a card keeps from its listing. When several cards
have the same one, it can be a lot, a listing with a choice, or copies of one card, so a person says which were sold.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, MatchMethod

BETWEEN_SERIALS = re.compile(r"[\s,;+&/|]+")
NO_CARD = "No card with this Custom Label or Item ID: pick the card."
SHARED_ITEM = "{count} cards have this Item ID. Pick every card that was sold."
UNKNOWN_IN_LOT = "The Custom Label names several cards, but there is no {missing}. Pick every card that was sold."
GROUP_IN_LOT = "This lot has cards of {serial}, a group of {count}. Pick every card, and say how many of that one."


@dataclass(frozen=True)
class Match:
    """``cards`` are the ones that were sold. Empty: ``problem`` says why a person has to pick, and ``maybe`` from
    which cards, when that is known."""

    cards: list[Card] = field(default_factory=list)
    method: MatchMethod | None = None
    problem: str = ""
    maybe: list[Card] = field(default_factory=list)


def find(session: Session, custom_label: str, item_id: str) -> Match:
    if custom_label:
        card = session.scalars(select(Card).where(Card.serial == custom_label)).first()
        if card is not None:
            return Match([card], MatchMethod.CUSTOM_LABEL)
        lot = _named_in_label(session, custom_label)
        if lot is not None:
            return lot
    if item_id:
        cards = list(session.scalars(select(Card).where(Card.ebay_item_id == item_id).order_by(Card.serial)))
        if len(cards) == 1:
            return Match(cards, MatchMethod.ITEM_ID)
        if cards:
            return Match(problem=SHARED_ITEM.format(count=len(cards)), maybe=cards)
    return Match(problem=NO_CARD)


def _named_in_label(session: Session, custom_label: str) -> Match | None:
    """The cards of a lot whose serials are in its Custom Label. None when the label isn't about serials."""
    serials = list(dict.fromkeys(filter(None, BETWEEN_SERIALS.split(custom_label))))
    found = {card.serial: card for card in session.scalars(select(Card).where(Card.serial.in_(serials)))}
    if len(serials) == 1 or not found:
        return None
    cards = [found[serial] for serial in serials if serial in found]
    missing = [serial for serial in serials if serial not in found]
    if missing:
        return Match(problem=UNKNOWN_IN_LOT.format(missing=missing[0]), maybe=cards)
    group = next((card for card in cards if card.group_count > 1), None)
    if group is not None:
        return Match(problem=GROUP_IN_LOT.format(serial=group.serial, count=group.group_count), maybe=cards)
    return Match(cards, MatchMethod.CUSTOM_LABEL)
