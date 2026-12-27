"""The low-value cards, kept by count: /api/inventory/low-value. See services/low_value_cards.py."""

from __future__ import annotations

from dataclasses import asdict, replace
from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..models import LowValueMove, LowValuePile
from ..permissions import Permission, may
from ..services import accounts as acct
from ..services import business, lot_shares, low_value_cards, named_piles, pile_prices, sales
from .events import CardConsignmentOut, NewCardIn, PaymentIn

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


class PileOut(BaseModel):
    """A pile with a name. ``asking_price_cents`` is for one card."""

    id: int
    name: str
    asking_price_cents: int | None
    cards: int
    cost_cents: int
    # The deal of someone else's cards. null: they are ours.
    consignment: CardConsignmentOut | None

    @classmethod
    def of(cls, session: Session, pile: LowValuePile) -> PileOut:
        left = low_value_cards.pool(session, pile_id=pile.id)
        return cls(
            id=pile.id,
            name=pile.name,
            asking_price_cents=pile.asking_price_cents,
            consignment=CardConsignmentOut.of(pile),
            **asdict(left),
        )


class LowValueOut(BaseModel):
    """One pile: the cards in no named pile, or those of ``pile_id``. ``piles`` are all the ones with a name."""

    pile_id: int | None
    piles: list[PileOut]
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


class PileIn(BaseModel):
    name: str = Field(max_length=120)
    asking_price_cents: int | None = None


class FromPile(BaseModel):
    """null: the low-value cards in no named pile."""

    pile_id: int | None = None


class AddIn(FromPile):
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


class BinderIn(FromPile):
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
    fee_cents: int | None = None


class PulledCardIn(NewCardIn):
    """``price_cents`` is the cost that comes out of the pile. Only someone who may not see costs leaves it out."""

    price_cents: int | None = None


class PullOutIn(FromPile):
    move_date: date
    card: PulledCardIn
    lot: str = Field(default="", max_length=120)
    # Only used when the lot's own date is not known.
    bought_on: date | None = None
    sale: SoldForIn | None = None


class PulledOut(BaseModel):
    move: MoveOut
    card_id: int
    serial: str


class GiveawayIn(FromPile):
    move_date: date
    cards: int
    note: str = Field(default="", max_length=120)
    post_now: bool = False


class LostIn(FromPile):
    move_date: date
    cards: int
    note: str = Field(max_length=120)
    post_now: bool = False
    # Only for someone else's cards: what we agreed to pay their owner for them.
    owed_cents: int = 0


class BackIn(BaseModel):
    """Someone else's cards that went back to them."""

    pile_id: int
    move_date: date
    cards: int
    note: str = Field(default="", max_length=120)


class ExpectedOut(BaseModel):
    cards: int
    cost_cents: int


class CountIn(FromPile):
    """``are_gone``: the missing cards are written off. Otherwise only the number changes."""

    count_date: date
    counted: int
    are_gone: bool
    post_now: bool = False


@router.get("")
def get_low_value_cards(session: DbSession, _user: CurrentUser, pile_id: int | None = None) -> LowValueOut:
    """One pile, every change to it (newest first), and how 1290 in the books compares with all cards in the app."""
    named_piles.check_pile(session, pile_id)
    pool, today = low_value_cards.pool(session, pile_id=pile_id), business.today(session)
    books = low_value_cards.compare_with_books(session, today)
    return LowValueOut(
        pile_id=pile_id,
        piles=[PileOut.of(session, pile) for pile in named_piles.every_pile(session)],
        cards=pool.cards,
        cost_cents=pool.cost_cents,
        no_lot_cents=max(lot_shares.unclaimed_cost_cents(session), 0) if pile_id is None else pool.cost_cents,
        sold=[MonthSoldOut(**asdict(month)) for month in pile_prices.sold_by_month(session, pile_id)],
        idle_since=pile_prices.idle_since(session, today, pile_id),
        old_binders=[binder.serial for binder in pile_prices.old_binders(session, today, pile_id)],
        books=BooksOut(
            inventory_account_cents=books.inventory_account_cents,
            cards_cost_cents=books.cards_cost_cents,
            difference_cents=books.difference_cents,
        ),
        moves=[MoveOut.of(move) for move in low_value_cards.moves(session) if move.pile_id == pile_id],
    )


@router.post("/piles", status_code=201)
def new_pile(body: PileIn, session: DbSession, user: CurrentUser) -> PileOut:
    pile = named_piles.save_pile(session, user, body.name, body.asking_price_cents)
    session.commit()
    return PileOut.of(session, pile)


@router.put("/piles/{pile_id}")
def change_pile(pile_id: int, body: PileIn, session: DbSession, user: CurrentUser) -> PileOut:
    pile = named_piles.save_pile(session, user, body.name, body.asking_price_cents, pile_id)
    session.commit()
    return PileOut.of(session, pile)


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
        pile_id=body.pile_id,
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/binders", status_code=201)
def make_binder(body: BinderIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Turns cards from the pool into one card to sell, with their share of the cost."""
    move = low_value_cards.make_binder(
        session,
        user,
        move_date=body.move_date,
        cards=body.cards,
        description=body.description,
        lot=body.lot,
        pile_id=body.pile_id,
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/giveaways", status_code=201)
def give_away(body: GiveawayIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Cards given away outside a Whatnot show. A show's own are saved with its results."""
    move = low_value_cards.give_away(
        session,
        user,
        move_date=body.move_date,
        cards=body.cards,
        note=body.note.strip(),
        post_now=body.post_now,
        pile_id=body.pile_id,
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/lost", status_code=201)
def write_off(body: LostIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Cards that were lost, damaged or thrown away."""
    move = low_value_cards.write_off(
        session,
        user,
        move_date=body.move_date,
        cards=body.cards,
        note=body.note,
        post_now=body.post_now,
        pile_id=body.pile_id,
        owed_cents=body.owed_cents,
    )
    session.commit()
    return MoveOut.of(move)


@router.post("/back", status_code=201)
def give_back(body: BackIn, session: DbSession, user: CurrentUser) -> MoveOut:
    """Unsold cards went back to their owner."""
    move = low_value_cards.give_back(session, user, **body.model_dump())
    session.commit()
    return MoveOut.of(move)


@router.get("/count")
def get_expected_count(on: date, session: DbSession, _user: CurrentUser, pile_id: int | None = None) -> ExpectedOut:
    """What the pile should have held at the end of a day, to compare a count with."""
    named_piles.check_pile(session, pile_id)
    pool = low_value_cards.pool(session, on, pile_id=pile_id)
    return ExpectedOut(cards=pool.cards, cost_cents=pool.cost_cents)


@router.post("/count", status_code=201)
def recount(body: CountIn, session: DbSession, user: CurrentUser) -> MoveOut:
    move = low_value_cards.recount(
        session,
        user,
        count_date=body.count_date,
        counted=body.counted,
        are_gone=body.are_gone,
        pile_id=body.pile_id,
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
    cost_cents = body.card.price_cents
    if cost_cents is None and may(user, Permission.SEE_COST):
        raise BookkeepingError("Enter what the card cost.")
    move = low_value_cards.pull_out(
        session,
        user,
        replace(body.card.to_service(), price_cents=cost_cents or 0),
        move_date=body.move_date,
        lot=body.lot,
        bought_on=body.bought_on,
        pile_id=body.pile_id,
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
            fee_cents=body.sale.fee_cents,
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
