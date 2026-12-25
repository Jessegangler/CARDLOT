"""Rows of a spreadsheet that are a box of low-value cards, such as "Dollar box, 400 cards" (#481).

One row with many cards can come in as a group of the same card, as before, or as a pile kept by count
(services/named_piles.py). Only a person knows which, so it is asked. A row with the name of a pile that has cards
already is most likely that pile again, so it stays out until a person says otherwise: nothing is doubled.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..imports.any_sheet.drafts import CardDraft
from ..models import CardStatus, InventoryImport, LowValueMove, LowValuePile, User, WaitingSale
from . import business, low_value_cards
from .card_names import name_key
from .named_piles import every_pile, save_pile

BOX_FROM = 20  # a row with fewer cards is not asked about: it is a few of the same card
ON_THE_SHELF = (CardStatus.HOLD, CardStatus.LISTED)


class Becomes(StrEnum):
    CARDS = "cards"  # a group in the inventory
    PILE = "pile"
    OUT = "out"


@dataclass(frozen=True)
class Box:
    draft: CardDraft
    becomes: Becomes
    cards_in_pile: int | None  # in our pile with the same name. None when there is no such pile

    @property
    def name(self) -> str:
        return " ".join(str(self.draft.details["description"]).split())[: LowValuePile.name.type.length].strip()

    @property
    def asking_price_cents(self) -> int | None:
        return self.draft.details.get("listed_price_cents") or None


def boxes_in(session: Session, drafts: Sequence[CardDraft], answers: Mapping[tuple[str, int], Becomes]) -> list[Box]:
    """The rows to ask about, the ones that may be in already first, and then the biggest."""
    piles = {pile.name_key: pile for pile in every_pile(session)}
    left = low_value_cards.each_pile(session)
    boxes = []
    for draft in drafts:
        if draft.details["status"] not in ON_THE_SHELF:
            continue
        pile = piles.get(name_key(Box(draft, Becomes.PILE, None).name))
        answer = answers.get((draft.sheet, draft.row))
        if pile is not None and pile.consignment is not None:
            if answer == Becomes.PILE:
                owner = pile.consignment.contact.name
                raise BookkeepingError(f'"{pile.name}" is a pile with cards of {owner}. Give yours another name first.')
            pile = None
        cards_in_pile = left[pile.id].cards if pile is not None and pile.id in left else None
        if answer is None and not cards_in_pile and draft.cards < BOX_FROM:
            continue
        boxes.append(Box(draft, answer or (Becomes.OUT if cards_in_pile else Becomes.CARDS), cards_in_pile))
    return sorted(boxes, key=lambda box: (not box.cards_in_pile, -box.draft.cards))


def save(session: Session, user: User | None, made: InventoryImport, boxes: Sequence[Box]) -> None:
    """Books nothing, like the rest of the import. The cards count from today, the day they came in."""
    for box in boxes:
        key = name_key(box.name)
        pile = session.scalar(select(LowValuePile).where(LowValuePile.name_key == key))
        if pile is None:
            pile = save_pile(session, user, box.name, box.asking_price_cents)
            pile.inventory_import_id = made.id
        move = low_value_cards.add_cards(
            session,
            user,
            move_date=business.today(session),
            cards=box.draft.cards,
            cost_cents=int(box.draft.details["cost_cents"]),
            note=f"From {made.file_name}"[: LowValueMove.note.type.length],
            pile_id=pile.id,
        )
        move.inventory_import_id = made.id
    session.flush()


def used_since(session: Session, import_id: int) -> dict[str, str]:
    """The piles this import can't be taken out of any more, and why."""
    came = select(LowValueMove).where(LowValueMove.inventory_import_id == import_id)
    last_by_pile = {move.pile_id: move.id for move in session.scalars(came.order_by(LowValueMove.id))}
    waiting = {
        each.get("pile_id")
        for sale in session.scalars(
            select(WaitingSale).where(WaitingSale.paid_sale_id.is_(None), WaitingSale.cancelled_at.is_(None))
        )
        for each in sale.from_pile or []
    }
    used = {}
    for pile_id, last in last_by_pile.items():
        name = session.get(LowValuePile, pile_id).name
        if session.scalar(select(LowValueMove.id).where(LowValueMove.pile_id == pile_id, LowValueMove.id > last)):
            used[name] = "changed"
        elif pile_id in waiting:
            used[name] = "in a sale that waits for payment"
    return used


def take_out(session: Session, import_id: int) -> None:
    """Undo the import's part. A pile it made goes too."""
    session.execute(delete(LowValueMove).where(LowValueMove.inventory_import_id == import_id))
    still_used = select(LowValueMove.pile_id).where(LowValueMove.pile_id.is_not(None))
    made = LowValuePile.inventory_import_id == import_id
    session.execute(delete(LowValuePile).where(made, LowValuePile.id.not_in(still_used)))
