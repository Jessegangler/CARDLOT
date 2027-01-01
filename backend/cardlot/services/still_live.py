"""The "Still live on eBay" list (#231, step 1): cards that left us while Listed, whose eBay listing may still be for
sale. Works without eBay connected: each has the link to its listing, or to the seller's active listings when CARDLOT
has no item number. A person ends the listing on eBay and ticks it here, or, for a listing CARDLOT made and with eBay
connected, clicks "End the listing" (step 2, services/ebay_ending.py)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardStatus, EbayListing, StillLiveOnEbay, User, utcnow
from ..permissions import Permission, require
from . import ebay_health, ebay_quantities, ebay_terms, selling_places
from .ebay_ending import can_end, free_the_rest, group_going_on, on_open_whatnot_show, others_in

EBAY_ITEM_PAGE = "https://www.ebay.com/itm/"
# The seller's own active listings on eBay, for a card CARDLOT has no item number for.
EBAY_ACTIVE_LISTINGS = "https://www.ebay.com/sh/lst/active"
TAKEN_OFF = "none"
HOW_WORDS = {
    "in_person": "sold in person or at a card show",
    "whatnot": "sold or put in a show on Whatnot",
    "direct": "sold by DM",
    "trade": "traded",
    "ebay": "sold on eBay",
    "consignment": "handed over to be sold for us",
    TAKEN_OFF: "taken off",
}


@dataclass(frozen=True)
class StillLive:
    id: int
    card_id: int
    serial: str
    description: str
    how: str
    left_at: datetime
    ebay_item_id: str
    link: str
    say: str
    can_end: bool  # "End the listing" is offered: eBay is connected and CARDLOT made the listing
    end_problem: str  # why CARDLOT's last try to end it by itself failed, or ""
    take_out: bool = False  # its listing has other cards to pick from and goes on without this one
    lower_to: int = 0  # of a group with cards left: how many eBay may still sell. Its listing goes on.


def _shown(session: Session, row: StillLiveOnEbay, connected: bool) -> StillLive | None:
    """None for a group that still has every card its listing offers."""
    link, say = _link(row.ebay_item_id)
    lower_to, take_out = 0, False
    several = ebay_terms.of_item(session, row.ebay_item_id) if row.ebay_item_id else None
    if several is not None and several.kind and (others := len(others_in(session, row))):
        take_out = several.kind == ebay_terms.Kind.CHOICES
        say = (
            f"A buyer can still pick this card in a listing with {others} more. Take it out now."
            if take_out
            else f"This card is in a lot with {others} more. End that listing now. The others go back on Hold."
        )
    listing = group_going_on(session, row.card)
    if listing is not None:
        lower_to, for_sale = ebay_quantities.copies_left(session, row.card), ebay_terms.for_sale(listing)
        if for_sale <= lower_to:
            return None
        if lower_to:
            say = f"eBay can still sell {for_sale} of them, and {lower_to} are left here. Lower the number now."
    return StillLive(
        id=row.id,
        card_id=row.card_id,
        serial=row.card.serial,
        description=row.card.description,
        how=HOW_WORDS.get(row.how) or selling_places.sold_at(session, row.how),
        left_at=row.left_at,
        ebay_item_id=row.ebay_item_id,
        link=link,
        say=say,
        can_end=can_end(row, connected),
        end_problem=row.end_problem,
        take_out=take_out,
        lower_to=lower_to,
    )


def _link(item_id: str) -> tuple[str, str]:
    if item_id:
        return f"{EBAY_ITEM_PAGE}{item_id}", "This card is live on eBay. End the listing now."
    return EBAY_ACTIVE_LISTINGS, "This card is marked Listed. Check eBay."


def _waiting():
    """Not ticked off yet."""
    return select(StillLiveOnEbay).where(StillLiveOnEbay.ended_at.is_(None))


def still_live(session: Session, ebay_connected: bool = False) -> list[StillLive]:
    """Every card still waiting for its eBay listing to be ended, oldest first."""
    shown = (_shown(session, row, ebay_connected) for row in session.scalars(_waiting().order_by(StillLiveOnEbay.id)))
    return [row for row in shown if row is not None]


def count_still_live(session: Session) -> int:
    return len(still_live(session))


def may_be_for_sale(session: Session, card: Card, *, alone: bool) -> bool:
    """Whether a listing that this card was in waits to be ended, so the card must not go up again. ``alone``: one that
    CARDLOT made for this card only doesn't count, because eBay finds it by the serial and it is taken over."""
    row = session.scalars(_waiting().where(StillLiveOnEbay.card_id == card.id)).first()
    if row is None or not alone:
        return row is not None
    listing = ebay_terms.of_item(session, row.ebay_item_id) if row.ebay_item_id else None
    made_by_hand = bool(row.ebay_item_id) and not row.ebay_offer_id
    return made_by_hand or (listing is not None and bool(listing.kind))


def on_again(session: Session, card: Card) -> None:
    """The card was listed again. eBay was asked first whether its old listing is still live: then that one was taken
    over, and nobody should end it. Otherwise it was over already."""
    session.flush()
    for row in session.scalars(_waiting().where(StillLiveOnEbay.card_id == card.id)):
        if row.ebay_offer_id:
            session.delete(row)
    ebay_health.keep_notice(session)


def mark_ended(session: Session, user: User, row_id: int) -> None:
    """A person ended the listing on eBay and ticks it off. Shows in History."""
    require(user, "tick off eBay listings", Permission.LIST_ON_EBAY)
    row = session.get(StillLiveOnEbay, row_id)
    if row is None:
        raise NotFound(f"Nothing on the list has number {row_id}.")
    if row.ended_at is not None:
        raise BookkeepingError(f"The listing for {row.card.serial} is already ticked off as ended.")
    row.ended_at, row.ended_by_id = utcnow(), user.id
    audit.log(session, user, "ebay.listing_ended_by_hand", "card", row.card_id, row.card.serial)
    free_the_rest(session, row)
    ebay_health.keep_notice(session)


@dataclass(frozen=True)
class LiveCard:
    card_id: int
    serial: str
    description: str
    link: str
    say: str


def live_card(card: Card) -> LiveCard:
    """What a screen says about a card that is on eBay now, with the way to its listing."""
    link, say = _link(card.ebay_item_id)
    return LiveCard(card.id, card.serial, card.description, link, say)


def listed_among(session: Session, card_ids: list[int]) -> list[LiveCard]:
    """The Listed ones of these cards, to warn before they leave."""
    query = select(Card).where(Card.id.in_(card_ids), Card.status == CardStatus.LISTED).order_by(Card.serial)
    return [live_card(card) for card in session.scalars(query)]


def to_list_again(session: Session) -> list[StillLiveOnEbay]:
    """Cards whose listing CARDLOT made was ended because they left, and that came back unsold: from a Whatnot show, or
    because the sale was undone. A person says whether to list them again. Not the bundle box: it never goes to eBay."""
    from .whatnot import bundle_box  # here, so the two modules never import each other

    box_name = bundle_box(session)["name"]

    latest: dict[int, StillLiveOnEbay] = {}
    for row in session.scalars(select(StillLiveOnEbay).order_by(StillLiveOnEbay.id)):
        latest[row.card_id] = row
    several = set(session.scalars(select(EbayListing.ebay_item_id).where(EbayListing.kind != "")))
    return [
        row
        for row in latest.values()
        if row.ended_at is not None
        and row.ebay_item_id not in several  # its offer was for the other cards too
        and row.ebay_offer_id
        and row.how != TAKEN_OFF
        and not row.stays_off
        and row.card.status == CardStatus.HOLD
        and row.card.group_count == 1
        and not row.card.ebay_order_id
        and row.card.location != box_name
        and not on_open_whatnot_show(session, row.card)
    ]


def keep_off_ebay(session: Session, user: User, row_id: int) -> None:
    """A person said no to listing it again."""
    require(user, "decide about eBay listings", Permission.LIST_ON_EBAY)
    row = session.get(StillLiveOnEbay, row_id)
    if row is None:
        raise NotFound(f"Nothing on the list has number {row_id}.")
    row.stays_off = True
    session.flush()
