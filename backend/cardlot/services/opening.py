"""Opening a sealed box or pack: its cost goes to the cards that came out (#436).

Nothing is booked. The box and its cards are both stock, so the cost stays in 1290, as when a card is pulled out of the
low-value pile. To the cent: what came out costs exactly what the box cost.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import Select, delete, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..errors import BookkeepingError, Figures, NotFound
from ..models import Card, CardPhoto, CardStatus, SealedOpening, SealedOpeningCard, User
from ..money import Cents, dollars
from ..permissions import Permission, require
from . import ebay_group_orders, ledger, waiting_sales
from .card_names import use_one_spelling
from .card_traces import CARDS, done_with, fingerprint_of_new
from .cards import cost_per_card_cents, load_own_card
from .ebay_ending import on_open_whatnot_show
from .ebay_kinds import is_sealed
from .purchases import NewCard, create_new_card

# Links that came with the opening itself: a picture taken for the form doesn't stop an undo.
PART_OF_OPENING = ("sealed_opening_cards", "card_photos")


@dataclass(frozen=True)
class Opening:
    id: int
    opened_on: date
    cost_cents: Cents
    cards: int  # a group counts as all its cards
    why_not: str  # why it can't be undone any more, or ""


@dataclass(frozen=True)
class Opened:
    box: Card
    cards: list[Card]


def open_one(session: Session, user: User | None, card_id: int, came_out: Sequence[NewCard], opened_on: date) -> Opened:
    """Open one of them. The cards are bought when the box was, and are in its lot. Sharing out what the box cost takes
    someone who may see it: anyone else would have to guess, and a right guess gives it away."""
    require(user, "log cards", Permission.EDIT_CARDS)
    require(user, "share out what a sealed box cost", Permission.SEE_COST)
    start_transaction(session)
    box = load_own_card(session, card_id)
    _check_can_open(session, box)
    ledger.require_open_period(session, opened_on)
    if box.purchase_date and opened_on < box.purchase_date:
        raise BookkeepingError(f"{box.serial} was bought on {box.purchase_date}, so it can't be opened before that.")
    cost_cents = cost_per_card_cents(box)
    if not came_out:
        raise BookkeepingError("Add the cards that came out.")
    if any(not card.description.strip() for card in came_out):
        raise BookkeepingError("Give every card a title.")
    if any(card.price_cents < 0 for card in came_out):
        raise BookkeepingError("A cost can't be negative.")
    total = sum(card.price_cents for card in came_out)
    if total != cost_cents:
        raise BookkeepingError(
            f"The cards cost {dollars(total)} together, but {box.serial} cost {dollars(cost_cents)}. "
            "Share out exactly that.",
            Figures.COST,
        )
    opening = SealedOpening(card_id=box.id, opened_on=opened_on, cost_cents=cost_cents)
    session.add(opening)
    session.flush()
    made = [create_new_card(session, card, box.purchase_date) for card in came_out]
    for card in made:
        card.lot = box.lot
        session.add(SealedOpeningCard(opening_id=opening.id, card_id=card.id))
    use_one_spelling(session, user)
    for card in made:
        card.import_fingerprint = fingerprint_of_new(card)
    if box.group_count > 1:
        box.group_count -= 1
        box.cost_cents -= cost_cents
    else:
        box.status, box.cost_cents = CardStatus.OPENED, 0
    came = sum(card.group_count for card in made)
    audit.log(session, user, "card.opened", "card", box.id, f"{box.serial}, {came:,} cards, {dollars(cost_cents)}")
    session.flush()
    return Opened(box, made)


def _check_can_open(session: Session, box: Card) -> None:
    if not is_sealed(box):
        raise BookkeepingError(f"{box.serial} isn't a sealed box or pack.")
    if box.status != CardStatus.HOLD:
        raise BookkeepingError(f"{box.serial} is up for sale. End its listing first, so it can't sell while open.")
    if box.ebay_order_id or ebay_group_orders.waiting(session, box) >= box.group_count:
        raise BookkeepingError(f"{box.serial} already sold on eBay and waits for the payout.")
    if on_open_whatnot_show(session, box):
        raise BookkeepingError(f"{box.serial} is in a Whatnot show that isn't finished.")
    if buyer := waiting_sales.waiting_for(session).get(box.id):
        raise BookkeepingError(f"{box.serial} waits for {buyer} to pay.")


def openings(session: Session, card_id: int) -> list[Opening]:
    rows = session.scalars(
        select(SealedOpening).where(SealedOpening.card_id == card_id).order_by(SealedOpening.id.desc())
    )
    return [
        Opening(row.id, row.opened_on, row.cost_cents, _cards_of(session, row), _why_not(session, row)) for row in rows
    ]


def undo(session: Session, user: User | None, opening_id: int) -> Card:
    """It wasn't opened after all: its cards go, and it is on Hold again at its old cost."""
    require(user, "log cards", Permission.EDIT_CARDS)
    start_transaction(session)
    row = session.get(SealedOpening, opening_id)
    if row is None:
        raise NotFound("That box was already put back together.")
    if why_not := _why_not(session, row):
        raise BookkeepingError(why_not)
    box, came = session.get_one(Card, row.card_id), _cards_of(session, row)
    if box.status == CardStatus.OPENED:
        box.status = CardStatus.HOLD
    else:
        box.group_count += 1
    box.cost_cents += row.cost_cents
    ids = list(session.scalars(_card_ids(row)))
    for table, column in (
        (SealedOpeningCard, SealedOpeningCard.card_id),
        (CardPhoto, CardPhoto.card_id),
        (Card, Card.id),
    ):
        session.execute(delete(table).where(column.in_(ids)))
    session.delete(row)
    detail = f"{box.serial}, {came:,} cards, {dollars(row.cost_cents)}"
    audit.log(session, user, "card.opening_undone", "card", box.id, detail)
    session.flush()
    return box


def _card_ids(row: SealedOpening) -> Select[tuple[int]]:
    return select(SealedOpeningCard.card_id).where(SealedOpeningCard.opening_id == row.id)


def _cards_of(session: Session, row: SealedOpening) -> int:
    return session.scalar(select(func.coalesce(func.sum(Card.group_count), 0)).where(Card.id.in_(_card_ids(row))))


def _why_not(session: Session, row: SealedOpening) -> str:
    box = session.get_one(Card, row.card_id)
    if box.status not in (CardStatus.OPENED, CardStatus.HOLD, CardStatus.LISTED):
        return f"This can't be undone: {box.serial} is {box.status.value.replace('_', ' ')} now."
    touched = done_with(session, CARDS.c.id.in_(_card_ids(row)), besides=PART_OF_OPENING)
    if not touched:
        return ""
    named = ", ".join(f"{serial} ({what})" for serial, what in list(touched.items())[:3])
    more = f" and {len(touched) - 3:,} more" if len(touched) > 3 else ""
    return f"This can't be undone, because its cards have been used since: {named}{more}."
