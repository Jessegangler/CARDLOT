"""The "Still live on eBay" list (#231, step 1): cards that left us while Listed, whose eBay listing may still be for
sale. Works without eBay connected: each has the link to its listing, or to the seller's active listings when CARDLOT
has no item number. A person ends the listing on eBay and ticks it here; nothing on eBay changes from this list."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardStatus, StillLiveOnEbay, User, utcnow
from .ledger import require_writer

EBAY_ITEM_PAGE = "https://www.ebay.com/itm/"
# The seller's own active listings on eBay, for a card CARDLOT has no item number for.
EBAY_ACTIVE_LISTINGS = "https://www.ebay.com/sh/lst/active"
HOW_WORDS = {
    "in_person": "sold in person or at a card show",
    "whatnot": "sold or put in a show on Whatnot",
    "direct": "sold by DM",
    "trade": "traded",
    "ebay": "sold on eBay",
    "none": "taken off",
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


def _shown(row: StillLiveOnEbay) -> StillLive:
    if row.ebay_item_id:
        link, say = f"{EBAY_ITEM_PAGE}{row.ebay_item_id}", "This card is live on eBay. End the listing now."
    else:
        link, say = EBAY_ACTIVE_LISTINGS, "This card is marked Listed. Check eBay."
    return StillLive(
        id=row.id,
        card_id=row.card_id,
        serial=row.card.serial,
        description=row.card.description,
        how=HOW_WORDS.get(row.how, row.how),
        left_at=row.left_at,
        ebay_item_id=row.ebay_item_id,
        link=link,
        say=say,
    )


def _waiting():
    """Not ticked off yet. A card that is Listed again (its sale undone) is with us, so its listing stands."""
    return (
        select(StillLiveOnEbay)
        .join(Card, Card.id == StillLiveOnEbay.card_id)
        .where(StillLiveOnEbay.ended_at.is_(None), Card.status != CardStatus.LISTED)
    )


def still_live(session: Session) -> list[StillLive]:
    """Every card still waiting for its eBay listing to be ended, oldest first."""
    return [_shown(row) for row in session.scalars(_waiting().order_by(StillLiveOnEbay.id))]


def count_still_live(session: Session) -> int:
    return len(list(session.scalars(_waiting())))


def mark_ended(session: Session, user: User, row_id: int) -> None:
    """A person ended the listing on eBay and ticks it off. Shows in History."""
    require_writer(user, "tick off eBay listings")
    row = session.get(StillLiveOnEbay, row_id)
    if row is None:
        raise NotFound(f"Nothing on the list has number {row_id}.")
    if row.ended_at is not None:
        raise BookkeepingError(f"The listing for {row.card.serial} is already ticked off as ended.")
    row.ended_at, row.ended_by_id = utcnow(), user.id
    audit.log(session, user, "ebay.listing_ended_by_hand", "card", row.card_id, row.card.serial)
    session.flush()
