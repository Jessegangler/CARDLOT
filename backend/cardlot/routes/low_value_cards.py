"""The low-value cards, kept by count: /api/inventory/low-value. See services/low_value_cards.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import LowValueMove
from ..services import accounts as acct
from ..services import business, lot_shares, low_value_cards, pile_prices, sales
from .events import NewCardIn, PaymentIn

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
    lot: str
    # The binder or the card they became.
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
            lot=move.lot,
            binder_serial=move.card.serial if move.card else None,
            binder_description=move.card.description if move.card else None,
            entry_status=move.entry.status.value if move.entry else None,
        )


class BooksOut(BaseModel):
    inventory_account_cents: int
    cards_cost_cents: int
    difference_cents: int


class MonthSoldOut(BaseModel):
    month: str
    cards: int
    price_cents: int


class LowValueOut(BaseModel):
    cards: int
    cost_cents: int
    # How much of the cost ever added is not marked as from a lot.
    no_lot_cents: int
    # Sold by count and in binders, the oldest month first.
    sold: list[MonthSoldOut]
    # The last day any left to be sold or given away, when that is long ago.
    idle_since: date | None
    # Serials of binders that are still here long after they were made.
    old_binders: list[str]
    books: BooksOut
    moves: list[MoveOut]


class AddIn(BaseModel):
    move_date: date
    cards: int
    cost_cents: int
    note: str = Field(default="", max_length=120)
    # How a new purchase was paid. null: the cost is already in the books, so nothing is booked.
    payment: PaymentIn | None
    lot: str = Field(default="", max_length=120)
    post_now: bool = False


class ChangeAddedIn(BaseModel):
    move_date: date
    cards: int
    cost_cents: int
    note: str = Field(default="", max_length=120)
    lot: str = Field(default="", max_length=120)
    # True: how they were paid stays as it was. False: ``payment`` says it again, null meaning it is in the books.
    keep_payment: bool = True
    payment: PaymentIn | None = None
    # Only for a payment that was not booked before.
    post_now: bool = False


class BinderIn(BaseModel):
    move_date: date
    cards: int
    description: str = Field(max_length=255)
    # The lot all of them came from. Empty when they are mixed.
    lot: str = Field(default="", max_length=120)


class LotShareIn(BaseModel):
    lot: str = Field(max_length=120)
    # Only the part in low-value cards, not the cards of the lot that are logged. 0 takes it off.
    cost_cents: int
    cards: int | None = None


class SoldForIn(BaseModel):
    """The card is sold already: book that too."""

    price_cents: int
    payment_method: acct.PaymentMethod
    buyer_state: str
    reference: str = Field(max_length=120)
    post_now: bool = False


class PullOutIn(BaseModel):
    move_date: date
    # ``price_cents`` is the cost that comes out of the pile.
    card: NewCardIn
    lot: str = Field(default="", max_length=120)
    # Only used when the lot's own date is not known.
    bought_on: date | None = None
    sale: SoldForIn | None = None


class PulledOut(BaseModel):
    move: MoveOut
    card_id: int
    serial: str


class GiveawayIn(BaseModel):
    move_date: date
    cards: int
    note: str = Field(default="", max_length=120)
    post_now: bool = False


class LostIn(BaseModel):
    move_date: date
    cards: int
    note: str = Field(max_length=120)
    post_now: bool = False


class ExpectedOut(BaseModel):
    cards: int
    cost_cents: int


class CountIn(BaseModel):
    """``are_gone``: the missing cards are written off. Otherwise only the number changes."""

    count_date: date
    counted: int
    are_gone: bool
    post_now: bool = False


@router.get("")
def get_low_value_cards(session: DbSession, _user: CurrentUser) -> LowValueOut:
    """The pool, every change to it (newest first), and how 1290 in the books compares with the cards in the app."""
    pool = low_value_cards.pool(session)
    books = low_value_cards.compare_with_books(session, business.today(session))
    return LowValueOut(
        cards=pool.cards,
        cost_cents=pool.cost_cents,
        no_lot_cents=max(lot_shares.unclaimed_cost_cents(session), 0),
        sold=[MonthSoldOut(**asdict(month)) for month in pile_prices.sold_by_month(session)],
        idle_since=pile_prices.idle_since(session, business.today(session)),
        old_binders=[binder.serial for binder in pile_prices.old_binders(session, business.today(session))],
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
        lot=body.lot,
        post_now=body.post_now,
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/binders", status_code=201)
def make_binder(body: BinderIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Turns cards from the pool into one card to sell, with their share of the cost."""
    move = low_value_cards.make_binder(
        session, user, move_date=body.move_date, cards=body.cards, description=body.description, lot=body.lot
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


@router.post("/lost", status_code=201)
def write_off(body: LostIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Cards that were lost, damaged or thrown away."""
    move = low_value_cards.write_off(
        session, user, move_date=body.move_date, cards=body.cards, note=body.note, post_now=body.post_now
    )
    session.commit()
    return MoveOut.of(move)


@router.get("/count")
def get_expected_count(on: date, session: DbSession, _user: CurrentUser) -> ExpectedOut:
    """What the pile should have held at the end of a day, to compare a count with."""
    pool = low_value_cards.pool(session, on)
    return ExpectedOut(cards=pool.cards, cost_cents=pool.cost_cents)


@router.post("/count", status_code=201)
def recount(body: CountIn, session: DbSession, user: CurrentUser) -> MoveOut:
    move = low_value_cards.recount(
        session,
        user,
        count_date=body.count_date,
        counted=body.counted,
        are_gone=body.are_gone,
        post_now=body.post_now,
    )
    session.commit()
    return MoveOut.of(move)


@router.put("/lots")
def put_lot_share(body: LotShareIn, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    """Marks part of the pile's cost as from a lot. Nothing is booked, and the pile stays as it is."""
    lot_shares.set_share(session, user, body.lot, body.cost_cents, body.cards)
    session.commit()
    return {"saved": True}


@router.post("/cards", status_code=201)
def pull_out(body: PullOutIn, session: DbSession, user: CurrentUser) -> PulledOut:
    """Logs one card from the pile on its own, and books its sale too when it is sold already: both or neither."""
    move = low_value_cards.pull_out(
        session, user, body.card.to_service(), move_date=body.move_date, lot=body.lot, bought_on=body.bought_on
    )
    if body.sale:
        sales.record_direct_sale(
            session,
            user,
            entry_date=body.move_date,
            reference=body.sale.reference,
            cards=[sales.SoldCard(move.card.id, body.sale.price_cents)],
            payment_method=body.sale.payment_method,
            buyer_state=body.sale.buyer_state,
            post_now=body.sale.post_now,
        )
    session.commit()
    return PulledOut(move=MoveOut.of(move), card_id=move.card.id, serial=move.card.serial)


@router.put("/moves/{move_id}")
def change_added(move_id: int, body: ChangeAddedIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Corrects cards that were added before."""
    move = low_value_cards.change_added(
        session,
        user,
        move_id,
        move_date=body.move_date,
        cards=body.cards,
        cost_cents=body.cost_cents,
        note=body.note,
        lot=body.lot,
        keep_payment=body.keep_payment,
        payment=body.payment.to_service() if body.payment else None,
        post_now=body.post_now,
    )
    session.commit()
    return MoveOut.of(move)


@router.delete("/moves/{move_id}")
def undo_move(move_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    low_value_cards.undo(session, user, move_id, business.today(session))
    session.commit()
    return {"undone": True}
