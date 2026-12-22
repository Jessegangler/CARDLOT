"""Card shows: /api/card-shows. See services/card_shows.py. Every change answers with the whole show."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..models import CardShow, CardShowBuy, CardShowSale
from ..services import accounts as acct
from ..services import card_shows, show_posting, show_results
from ..services.purchases import TradedCard
from ..services.sales import SoldCard
from .events import NewCardIn, PaymentIn, TradedCardIn

router = APIRouter(prefix="/api/card-shows", tags=["card shows"])

# Made on the device, so sending the same thing twice does nothing.
ClientId = Field(min_length=8, max_length=60)


class SoldLineIn(BaseModel):
    card_id: int
    price_cents: int


class CardIn(BaseModel):
    """Without a ``card_id`` it is ``count`` cards from the low-value pile, or one that isn't in CARDLOT.
    ``paid_cents`` is what the buyer pays for this card, tax included. Left out, it shares the rest of the total."""

    card_id: int | None = None
    paid_cents: int | None = None
    count: int = Field(default=1, ge=1, le=1_000_000)
    description: str = Field(default="", max_length=200)


class SaleIn(BaseModel):
    """``total_cents`` is what the buyer hands over: the sales tax is inside it."""

    client_id: str = ClientId
    payment_method: acct.PaymentMethod
    total_cents: int
    cards: list[CardIn]

    def to_service(self) -> card_shows.NewSale:
        cards = [card_shows.CardToSell(**card.model_dump()) for card in self.cards]
        return card_shows.NewSale(self.client_id, self.payment_method, self.total_cents, cards)


class LoggedSaleIn(BaseModel):
    """A sale kept in the browser before, with the tax on top of its prices."""

    client_id: str = ClientId
    payment_method: acct.PaymentMethod
    cards: list[SoldLineIn]

    def to_service(self) -> card_shows.LoggedSale:
        cards = [SoldCard(card.card_id, card.price_cents) for card in self.cards]
        return card_shows.LoggedSale(self.client_id, self.payment_method, cards)


class BookedBuyIn(BaseModel):
    client_id: str = ClientId
    vendor: str = Field(default="", max_length=120)
    description: str = Field(max_length=255)
    price_cents: int
    entry_id: int
    card_id: int | None = None


class ShowIn(BaseModel):
    """``sales`` and ``buys`` are only for a show that was kept in the browser before."""

    client_id: str = ClientId
    name: str = Field(max_length=120)
    show_date: date
    start_cash_cents: int
    sales: list[LoggedSaleIn] = []
    buys: list[BookedBuyIn] = []


class BoughtCardIn(BaseModel):
    """``price_cents`` left out: the card shares the rest of the total."""

    description: str = Field(max_length=255)
    price_cents: int | None = None


class BuyIn(BaseModel):
    """Everything bought from one person. ``total_cents`` is what we pay for all of it."""

    client_id: str = ClientId
    vendor: str = Field(max_length=120)
    total_cents: int
    cards: list[BoughtCardIn]
    payment: PaymentIn
    lot: str = Field(default="", max_length=120)

    def to_service(self) -> card_shows.NewBuy:
        cards = [card_shows.BoughtCard(card.description, card.price_cents) for card in self.cards]
        return card_shows.NewBuy(
            self.client_id, self.vendor, self.total_cents, cards, self.payment.to_service(), self.lot
        )


class TradeIn(BaseModel):
    """Our cards for theirs. The cash on top is what we paid from the box, or what they paid into it: never both."""

    client_id: str = ClientId
    vendor: str = Field(max_length=120)
    cards_out: list[TradedCardIn]
    cards_in: list[NewCardIn]
    cash_paid_cents: int = 0
    cash_received_cents: int = 0
    lot: str = Field(default="", max_length=120)

    def to_service(self) -> card_shows.NewTrade:
        return card_shows.NewTrade(
            self.client_id,
            self.vendor,
            [TradedCard(card.card_id, card.credit_cents) for card in self.cards_out],
            [card.to_service() for card in self.cards_in],
            self.cash_paid_cents,
            self.cash_received_cents,
            self.lot,
        )


class CloseIn(BaseModel):
    counted_cash_cents: int


class LineOut(BaseModel):
    card_id: int | None
    serial: str
    description: str
    count: int
    price_cents: int
    was_listed: bool
    paid_cents: int | None


class SaleOut(BaseModel):
    """The lines are without the tax. ``total_cents`` is what the buyer handed over."""

    client_id: str
    payment_method: str
    total_cents: int
    tax_cents: int
    lines: list[LineOut]

    @classmethod
    def of(cls, sale: CardShowSale) -> SaleOut:
        lines = [
            LineOut(
                card_id=line.card_id,
                serial=line.card.serial if line.card else "",
                description=line.description,
                count=line.count,
                price_cents=line.price_cents,
                was_listed=line.was_listed,
                paid_cents=line.paid_cents,
            )
            for line in sale.lines
        ]
        return cls(
            client_id=sale.client_id,
            payment_method=sale.payment_method,
            total_cents=card_shows.sale_total_cents(sale),
            tax_cents=card_shows.sale_tax_cents(sale),
            lines=lines,
        )


class BoughtCardOut(BaseModel):
    card_id: int
    description: str
    price_cents: int


class TradedCardOut(BaseModel):
    serial: str
    description: str
    was_listed: bool


class BuyOut(BaseModel):
    """In a trade ``cards_out`` are our cards that went into it, ``price_cents`` is the cash we paid on top, and
    ``received_cents`` the cash they paid us."""

    client_id: str
    vendor: str
    description: str
    price_cents: int
    received_cents: int
    payment_method: str
    cards: list[BoughtCardOut]
    cards_out: list[TradedCardOut]
    lot: str
    entry_id: int

    @classmethod
    def of(cls, buy: CardShowBuy) -> BuyOut:
        return cls(
            client_id=buy.client_id,
            vendor=buy.vendor,
            description=buy.description,
            price_cents=buy.price_cents,
            received_cents=buy.received_cents,
            payment_method=buy.payment_method,
            cards=[
                BoughtCardOut(card_id=line.card_id, description=line.description, price_cents=line.debit_cents)
                for line in card_shows.bought_cards(buy)
            ],
            cards_out=[
                TradedCardOut(
                    serial=card.serial, description=card.description, was_listed=card.serial in buy.listed_out.split()
                )
                for card in card_shows.traded_cards(buy)
            ],
            lot=buy.card.lot if buy.card else "",
            entry_id=buy.entry_id,
        )


class ShowOut(BaseModel):
    id: int
    client_id: str
    name: str
    show_date: date
    start_cash_cents: int
    expected_cash_cents: int
    closed: bool
    counted_cash_cents: int | None
    entry_id: int | None
    sales: list[SaleOut]
    buys: list[BuyOut]

    @classmethod
    def of(cls, show: CardShow) -> ShowOut:
        return cls(
            id=show.id,
            client_id=show.client_id,
            name=show.name,
            show_date=show.show_date,
            start_cash_cents=show.start_cash_cents,
            expected_cash_cents=card_shows.expected_cash_cents(show),
            closed=show.closed_at is not None,
            counted_cash_cents=show.counted_cash_cents,
            entry_id=show.entry_id,
            sales=[SaleOut.of(sale) for sale in card_shows.standing_sales(show)],
            buys=[BuyOut.of(buy) for buy in card_shows.standing_buys(show)],
        )


@router.get("/open")
def open_show(session: DbSession, _user: CurrentUser) -> ShowOut | None:
    """The show that is open now, on any device, or null."""
    shows = card_shows.open_shows(session)
    return ShowOut.of(shows[0]) if shows else None


class ResultOut(BaseModel):
    """The show that was closed last, and what it made. ``left_out`` cards aren't in the profit: we don't know their
    cost."""

    show: ShowOut
    profit_cents: int
    left_out: int


@router.get("/last")
def last_show(session: DbSession, _user: CurrentUser) -> ResultOut | None:
    """The show that was closed last, or null. It can be opened again until the next one is opened."""
    show = card_shows.last_show(session)
    if show is None:
        return None
    made = show_results.profit(session, show)
    return ResultOut(show=ShowOut.of(show), profit_cents=made.cents, left_out=made.left_out)


class WaitingOut(BaseModel):
    """A closed show with drafts. ``entries`` is how many Jesse still has to post."""

    show_id: int
    name: str
    show_date: date
    entries: int

    @classmethod
    def all(cls, session: Session) -> list[WaitingOut]:
        return [
            cls(show_id=show.id, name=show.name, show_date=show.show_date, entries=len(entries))
            for show in show_posting.shows_waiting(session)
            if (entries := show_posting.waiting(session, show))
        ]


@router.get("/waiting")
def waiting(session: DbSession, _user: CurrentUser) -> list[WaitingOut]:
    return WaitingOut.all(session)


@router.post("/{show_id}/post-all")
def post_all(show_id: int, session: DbSession, user: CurrentUser) -> list[WaitingOut]:
    """Posts the show's drafts, and answers with the shows that still have some."""
    show_posting.post_all(session, user, card_shows.load_show(session, show_id))
    session.commit()
    return WaitingOut.all(session)


@router.post("", status_code=201)
def create(body: ShowIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = card_shows.open_show(
        session,
        user,
        client_id=body.client_id,
        name=body.name,
        show_date=body.show_date,
        start_cash_cents=body.start_cash_cents,
        logged=[sale.to_service() for sale in body.sales],
        booked=[card_shows.BookedBuy(**buy.model_dump()) for buy in body.buys],
    )
    session.commit()
    return ShowOut.of(show)


@router.post("/{show_id}/sales")
def sell(show_id: int, body: SaleIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """Booked at once, and the cards are marked sold."""
    show = card_shows.load_show(session, show_id)
    card_shows.sell(session, user, show, body.to_service())
    session.commit()
    return ShowOut.of(show)


@router.delete("/{show_id}/sales/{client_id}")
def undo_sale(show_id: int, client_id: str, session: DbSession, user: CurrentUser) -> ShowOut:
    """Takes the sale out of the books and puts its cards back."""
    show = card_shows.load_show(session, show_id)
    card_shows.undo_sale(session, user, show, client_id)
    session.commit()
    return ShowOut.of(show)


@router.post("/{show_id}/buys")
def buy(show_id: int, body: BuyIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """Booked at once. Only a buy paid in cash changes what should be in the box."""
    show = card_shows.load_show(session, show_id)
    card_shows.buy(session, user, show, body.to_service())
    session.commit()
    return ShowOut.of(show)


@router.post("/{show_id}/trades")
def trade(show_id: int, body: TradeIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """Booked at once. It shows with the buys, and is undone like one."""
    show = card_shows.load_show(session, show_id)
    card_shows.trade(session, user, show, body.to_service())
    session.commit()
    return ShowOut.of(show)


@router.delete("/{show_id}/buys/{client_id}")
def undo_buy(show_id: int, client_id: str, session: DbSession, user: CurrentUser) -> ShowOut:
    """Takes the buy out of the books, and its cards out of the inventory."""
    show = card_shows.load_show(session, show_id)
    card_shows.undo_buy(session, user, show, client_id)
    session.commit()
    return ShowOut.of(show)


@router.post("/{show_id}/close")
def close(show_id: int, body: CloseIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = card_shows.load_show(session, show_id)
    card_shows.close(session, user, show, body.counted_cash_cents)
    session.commit()
    return ShowOut.of(show)


@router.post("/{show_id}/open-again")
def open_again(show_id: int, session: DbSession, user: CurrentUser) -> ShowOut:
    """For a sale someone forgot. The cash is counted again at the next closing."""
    show = card_shows.load_show(session, show_id)
    card_shows.open_again(session, user, show)
    session.commit()
    return ShowOut.of(show)
