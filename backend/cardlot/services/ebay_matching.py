"""Which cards an eBay sale was for (#476), the same for an order and for a line of a payout file.

The Custom Label says it best: the serial of the card, or for a lot the serial of every card in it, such as
"CL-000001, CL-000002". Low-value cards nobody logged have the name of their pile, and how many: "Dollar box x100".
Without a label there is eBay's item number, which a card keeps from its listing. When several cards
have the same one, it is a lot that CARDLOT listed. If not, it can be a lot made by hand, a listing with a choice, or
copies of one card, so a person says which were sold.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, EbayListing, LowValuePile, MatchMethod
from . import ebay_terms
from .card_names import name_key
from .low_value_cards import POOL_DESCRIPTION

BETWEEN_SERIALS = re.compile(r"[\s,;+&/|]+")
NO_CARD = "No card with this Custom Label or Item ID: pick the card."
SHARED_ITEM = "{count} cards have this Item ID. Pick every card that was sold."
UNKNOWN_IN_LOT = "The Custom Label names several cards, but there is no {missing}. Pick every card that was sold."
HOW_MANY = "This sold cards from {pile}, but the Custom Label doesn't say how many. Pick the pile and type the number."
PILE_AND_COUNT = re.compile(r"(?P<name>.+?)\s*[x×]\s*(?P<count>[1-9]\d*)", re.IGNORECASE)
GROUP_IN_LOT = "This lot has cards of {serial}, a group of {count}. Pick every card, and say how many of that one."


@dataclass(frozen=True)
class FromPile:
    """Low-value cards sold by count. No ``pile_id``: the ones in no named pile."""

    pile_id: int | None
    count: int


@dataclass(frozen=True)
class Match:
    """``cards`` are the ones that were sold, or ``pile`` is where they came from. Neither: ``problem`` says why a
    person has to pick, and ``maybe`` from which cards, when that is known."""

    cards: list[Card] = field(default_factory=list)
    method: MatchMethod | None = None
    problem: str = ""
    maybe: list[Card] = field(default_factory=list)
    pile: FromPile | None = None


def find(session: Session, custom_label: str, item_id: str) -> Match:
    if custom_label:
        card = session.scalars(select(Card).where(Card.serial == custom_label)).first()
        if card is not None:
            return Match([card], MatchMethod.CUSTOM_LABEL)
        named = _named_in_label(session, custom_label) or _pile_in_label(session, custom_label)
        if named is not None:
            return named
    if item_id:
        cards = list(session.scalars(select(Card).where(Card.ebay_item_id == item_id).order_by(Card.serial)))
        if len(cards) == 1:
            return Match(cards, MatchMethod.ITEM_ID)
        if cards and _is_lot(session, item_id):
            return Match(cards, MatchMethod.ITEM_ID)
        if cards:
            return Match(problem=SHARED_ITEM.format(count=len(cards)), maybe=cards)
    if custom_label and _pile_called(session, custom_label) is not None:
        return Match(problem=HOW_MANY.format(pile=custom_label.strip()))
    return Match(problem=NO_CARD)


def _is_lot(session: Session, item_id: str) -> bool:
    """A lot that CARDLOT listed: whoever buys it gets every card."""
    query = select(EbayListing.kind).where(EbayListing.ebay_item_id == item_id)
    return session.scalar(query) == ebay_terms.Kind.LOT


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


def _pile_in_label(session: Session, custom_label: str) -> Match | None:
    """The low-value pile that a Custom Label names, with how many. The name alone isn't enough: it can be where a
    logged card is kept, and one card or the whole box."""
    counted = PILE_AND_COUNT.fullmatch(custom_label.strip())
    found = _pile_called(session, counted["name"]) if counted else None
    if found is None or _pile_called(session, custom_label) is not None:  # a pile may be called "Box x2"
        return None
    return Match(method=MatchMethod.CUSTOM_LABEL, pile=FromPile(*found, int(counted["count"])))


def _pile_called(session: Session, name: str) -> tuple[int | None] | None:
    """The pile's id, which is None for the low-value cards in no named pile. None at all: there is no such pile."""
    key = name_key(name)
    if key == name_key(POOL_DESCRIPTION):
        return (None,)
    pile_id = session.scalar(select(LowValuePile.id).where(LowValuePile.name_key == key))
    return None if pile_id is None else (pile_id,)
