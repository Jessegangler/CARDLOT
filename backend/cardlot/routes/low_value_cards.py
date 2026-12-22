"""The low-value cards, kept by count: /api/inventory/low-value. See services/low_value_cards.py."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import LowValueMove
from ..services import low_value_cards
from .events import PaymentIn

router = APIRouter(prefix="/api/inventory/low-value", tags=["low-value cards"])


class MoveOut(BaseModel):
    """One change to the pool. ``cards`` and ``cost_cents`` are below zero when cards left it."""

    id: int
    kind: str
    move_date: date
    cards: int
    cost_cents: int
    note: str
    show_id: int | None
    binder_serial: str | None
    binder_description: str | None
    entry_status: str | None

    @classmethod
    def of(cls, move: LowValueMove) -> MoveOut:
        return cls(
            id=move.id,
            kind=move.kind.value,
            move_date=move.move_date,
            cards=move.cards,
            cost_cents=move.cost_cents,
            note=move.note,
            show_id=move.show_id,
            binder_serial=move.card.serial if move.card else None,
            binder_description=move.card.description if move.card else None,
            entry_status=move.entry.status.value if move.entry else None,
        )


class BooksOut(BaseModel):
    inventory_account_cents: int
    cards_cost_cents: int
    difference_cents: int


class LowValueOut(BaseModel):
    cards: int
    cost_cents: int
    books: BooksOut
    moves: list[MoveOut]


class AddIn(BaseModel):
    move_date: date
    cards: int
    cost_cents: int
    note: str = Field(default="", max_length=120)
    # How a new purchase was paid. null: the cost is already in the books, so nothing is booked.
    payment: PaymentIn | None
    post_now: bool = False


class BinderIn(BaseModel):
    move_date: date
    cards: int
    description: str = Field(max_length=255)


class GiveawayIn(BaseModel):
    move_date: date
    cards: int
    note: str = Field(default="", max_length=120)
    post_now: bool = False


@router.get("")
def get_low_value_cards(session: DbSession, _user: CurrentUser) -> LowValueOut:
    """The pool, every change to it (newest first), and how 1290 in the books compares with the cards in the app."""
    pool = low_value_cards.pool(session)
    books = low_value_cards.compare_with_books(session, date.today())
    return LowValueOut(
        cards=pool.cards,
        cost_cents=pool.cost_cents,
        books=BooksOut(
            inventory_account_cents=books.inventory_account_cents,
            cards_cost_cents=books.cards_cost_cents,
            difference_cents=books.difference_cents,
        ),
        moves=[MoveOut.of(move) for move in low_value_cards.moves(session)],
    )


@router.post("/add", status_code=201)
def add_cards(body: AddIn, session: DbSession, user: CurrentUser) -> MoveOut:
    move = low_value_cards.add_cards(
        session,
        user,
        move_date=body.move_date,
        cards=body.cards,
        cost_cents=body.cost_cents,
        note=body.note,
        payment=body.payment.to_service() if body.payment else None,
        post_now=body.post_now,
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/binders", status_code=201)
def make_binder(body: BinderIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Turns cards from the pool into one card to sell, with their share of the cost."""
    move = low_value_cards.make_binder(
        session, user, move_date=body.move_date, cards=body.cards, description=body.description
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/giveaways", status_code=201)
def give_away(body: GiveawayIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Cards given away outside a Whatnot show. A show's own are saved with its results."""
    move = low_value_cards.give_away(
        session, user, move_date=body.move_date, cards=body.cards, note=body.note.strip(), post_now=body.post_now
    )
    session.commit()
    return MoveOut.of(move)


@router.delete("/moves/{move_id}")
def undo_move(move_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    low_value_cards.undo(session, user, move_id, date.today())
    session.commit()
    return {"undone": True}
