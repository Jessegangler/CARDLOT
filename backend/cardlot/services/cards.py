"""Card helpers the posting rules share: creating cards with serials, loading cards, per-card cost."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date

from sqlalchemy import CompoundSelect, func, select, update
from sqlalchemy.orm import Session, object_session

from ..errors import BookkeepingError
from ..models import (
    BelowLowestRequest,
    Card,
    CardStatus,
    Channel,
    PayoutLine,
    RequestState,
    RestoreNote,
    SaleItem,
    StillLiveOnEbay,
    utcnow,
)
from . import business, ebay_ending, ebay_group_orders

SERIAL_DIGITS = 6
GONE_STATUSES = (CardStatus.SOLD, CardStatus.LOST, CardStatus.GIVEN_AWAY)
SELLABLE_STATUSES = {CardStatus.HOLD, CardStatus.LISTED}


def next_serial(session: Session) -> str:
    return next_serials(session, 1)[0]


def next_serials(session: Session, count: int) -> list[str]:
    """Inventory serials run CL-000001, CL-000002, ..., with the business's own letters (#428)."""
    prefix = business.serial_prefix(session)
    highest = session.scalar(select(func.max(Card.serial)).where(Card.serial.like(f"{prefix}%")))
    # After a restore, never a number again that was used before it (#263): eBay knows serials as Custom Labels.
    floors = session.scalars(select(RestoreNote.serial_floor)).all()
    # Numbers are compared, not text: a floor saved under other letters still counts.
    used = [int(serial.rsplit("-", 1)[-1]) for serial in (highest, *floors) if serial]
    first = max(used, default=0) + 1
    return [f"{prefix}{number:0{SERIAL_DIGITS}d}" for number in range(first, first + count)]


# What each answer rules out (#483). ``notApplicable`` in the frontend's cardFacts.ts says the same.
RULED_OUT = {
    ("graded_answer", "No"): ("grader", "grade", "cert_number"),
    ("graded_answer", "Yes"): ("condition",),
    ("numbered_answer", "No"): ("print_run",),
}


def ruled_out_by(answers: Mapping[str, object]) -> list[str]:
    """The fields that a card with these answers can't have."""
    return [field for (name, answer), fields in RULED_OUT.items() if answers.get(name) == answer for field in fields]


def check_answers(card: Card) -> None:
    """A card can't say it isn't graded or numbered and also hold those details (#483). Nothing is cleared for the
    person: they say which is right."""
    wrong = ""
    if card.graded_answer == "No" and (card.grader or card.grade or card.cert_number):
        wrong = "is marked not graded, but has a grading company, grade or cert number"
    elif card.graded_answer == "Yes" and card.condition:
        wrong = "is marked graded, but has a condition for a card that isn't"
    elif card.numbered_answer == "No" and card.print_run:
        wrong = "is marked not numbered, but has a print run"
    if wrong:
        raise BookkeepingError(f"{card.serial or card.description} {wrong}. Clear one or the other. Nothing was saved.")


def create_card(
    session: Session,
    description: str,
    cost_cents: int,
    group_count: int = 1,
    purchase_date: date | None = None,
    details: Mapping[str, object] | None = None,
) -> Card:
    """A new card with the next serial: Listed when ``details`` has a listed date, otherwise on Hold.
    ``purchase_date`` is the day it came into stock. ``details`` are more ``Card`` columns to fill in."""
    details = details or {}
    if group_count < 1:
        raise BookkeepingError(f"{description}: a group needs at least one card.")
    card = Card(
        serial=next_serial(session),
        description=description,
        cost_cents=cost_cents,
        group_count=group_count,
        purchase_date=purchase_date,
        status=CardStatus.LISTED if details.get("listed_date") else CardStatus.HOLD,
        **details,
    )
    check_answers(card)
    session.add(card)
    session.flush()
    return card


def sold_in_app() -> CompoundSelect[tuple[int]]:
    """The ids of the cards that a sale or a payout in the app is about."""
    return select(SaleItem.card_id).union(select(PayoutLine.card_id).where(PayoutLine.card_id.is_not(None)))


def load_card(session: Session, card_id: int) -> Card:
    card = session.get(Card, card_id)
    if card is None:
        raise BookkeepingError("This card isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return card


def load_sellable_card(session: Session, card_id: int) -> Card:
    """B2 B: a card that is already Sold (or away at the grader, or lost) is refused."""
    card = load_card(session, card_id)
    if card.status == CardStatus.WITH_SELLER and card.consignment:
        raise BookkeepingError(f"{card.serial} is with {card.consignment.contact.name}, who sells it for us.")
    if card.status not in SELLABLE_STATUSES:
        raise BookkeepingError(f"Card {card.serial} is {card.status.value} and cannot be sold.")
    return card


def load_own_card(session: Session, card_id: int) -> Card:
    """A card we can sell and that is ours, for what we may not do with someone else's: trade it, or have it graded."""
    card = load_sellable_card(session, card_id)
    if card.is_someone_elses:
        raise BookkeepingError(
            f"{card.serial} belongs to {card.consignment.contact.name}. We can only sell it for them."
        )
    return card


def take_one_sold(card: Card, channel: Channel) -> int:
    """Mark one card sold and return the cost that moves to 5000.

    B1 B: from a group, one card leaves at group cost / count and the count goes down; the last card
    in a group takes whatever cost is left, so 1290 always matches to the cent.
    """
    end_lowest_price_requests(object_session(card), card)
    cost = cost_per_card_cents(card)
    if card.group_count > 1:
        card.group_count -= 1
        card.cost_cents -= cost
        return cost
    card.status, card.sold_channel = CardStatus.SOLD, channel
    return cost


def end_lowest_price_requests(session: Session, card: Card) -> None:
    """Whoever sold it: when it comes back, going below its lowest price takes a new yes (services/below_lowest.py)."""
    still_open = update(BelowLowestRequest).where(
        BelowLowestRequest.card_id == card.id, BelowLowestRequest.state.in_(RequestState.still_open())
    )
    session.execute(still_open.values(state=RequestState.OVER))


def card_leaving(session: Session, cards: Sequence[Card], how: Channel, *, whole_groups: bool = False) -> list[Card]:
    """Call the moment cards leave us, in the same save and before they are marked sold. Gives back the ones that are
    Listed, so whoever is selling can check eBay, and puts each on the "Still live on eBay" list (#231, step 1) until
    its listing is ended. When Jesse's switch is on, CARDLOT ends the listings it made right after this save (step 2,
    services/ebay_ending.py). It never blocks the sale: the buyer is standing there. ``whole_groups``: a group goes with
    all its cards, not one of them."""
    listed = [card for card in cards if card.status == CardStatus.LISTED]
    if how == Channel.EBAY:  # eBay sold it: its listing is over
        return listed
    sold = [card.serial for card in cards if card.ebay_order_id]
    if sold:
        raise BookkeepingError(
            f"Sold on eBay, waiting for payout: {', '.join(sold)}. It can't leave another way. "
            "If the eBay order is cancelled, CARDLOT frees it at the next check."
        )
    for card in cards:
        waiting = ebay_group_orders.waiting(session, card)
        if waiting and (whole_groups or waiting >= card.group_count):
            raise BookkeepingError(
                f"{card.serial}: eBay sold {waiting} of the {card.group_count} here, waiting for payout. "
                "They can't leave another way."
            )
    already = {
        row.card_id: row
        for row in session.scalars(
            select(StillLiveOnEbay).where(
                StillLiveOnEbay.card_id.in_([card.id for card in listed]), StillLiveOnEbay.ended_at.is_(None)
            )
        )
    }
    for row in already.values():  # another copy of a group, or the last one: this is the departure that counts now
        row.how, row.left_at = how.value, utcnow()
    added = [
        StillLiveOnEbay(
            card_id=card.id, how=how.value, ebay_item_id=card.ebay_item_id, ebay_offer_id=card.ebay_offer_id
        )
        for card in listed
        if card.id not in already
    ]
    session.add_all(added)
    ebay_ending.wait_to_end(session, [*already.values(), *added])
    return listed


def back_with_us(session: Session, cards: Sequence[Card]) -> None:
    """Undo card_leaving: what left is back, so its listing stands and it comes off "Still live on eBay"."""
    ids = [card.id for card in cards]
    for row in session.scalars(
        select(StillLiveOnEbay).where(StillLiveOnEbay.card_id.in_(ids), StillLiveOnEbay.ended_at.is_(None))
    ):
        session.delete(row)


def put_back(card: Card, cost_cents: int) -> None:
    """Undo take_one_sold: the card is in inventory again with its cost (B5 cancel or return, or an undone entry)."""
    if card.status in GONE_STATUSES:
        card.status, card.sold_channel = CardStatus.HOLD, None
        card.cost_cents = cost_cents
        card.ebay_order_id, card.ebay_order_by_hand = "", False  # back again: no longer waits for an eBay payout (#231)
        return
    card.group_count += 1
    card.cost_cents += cost_cents


def cost_per_card_cents(card: Card) -> int:
    """B1 B: selling one card from a group uses group cost / count (rounded down; the last card takes the rest)."""
    return card.cost_cents // card.group_count if card.group_count > 1 else card.cost_cents
