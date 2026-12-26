"""Card shows: /api/card-shows. See services/card_shows.py. Every change answers with the whole show."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, object_session

from ..deps import CurrentUser, DbSession
from ..models import CardShow, CardShowBuy, CardShowDraft, CardShowSale, User, as_utc
from ..services import accounts as acct
from ..services import (
    calendar_shows,
    card_shows,
    sales_tax,
    show_booking,
    show_changes,
    show_drafts,
    show_events,
    show_posting,
    show_results,
    show_table_fee,
)
from ..services.purchases import TradedCard
from ..services.sales import SoldCard
from .business import SalesTaxRuleOut
from .events import NewCardIn, PaymentIn, TradedCardIn

router = APIRouter(prefix="/api/card-shows", tags=["card shows"])

# Made on the device, so sending the same thing twice does nothing.
ClientId = Field(min_length=8, max_length=60)


class SoldLineIn(BaseModel):
    card_id: int
    price_cents: int


class CardIn(BaseModel):
    """Without a ``card_id`` it is ``count`` cards from a low-value pile, or one that isn't in CARDLOT. ``pile_id`` is
    for a pile with a name.
    ``paid_cents`` is what the buyer pays for this card, tax included. Left out, it shares the rest of the total."""

    card_id: int | None = None
    paid_cents: int | None = None
    count: int = Field(default=1, ge=1, le=1_000_000)
    description: str = Field(default="", max_length=200)
    pile_id: int | None = None


class SaleIn(BaseModel):
    """``total_cents`` is what the buyer hands over: the sales tax is inside it. Where the tax comes on top at a show
    (``tax`` in ShowOut), it is the price without it."""

    client_id: str = ClientId
    payment_method: acct.PaymentMethod
    total_cents: int
    cards: list[CardIn]
    buyer: str = Field(default="", max_length=120)
    fee_cents: int | None = None

    def to_service(self) -> card_shows.NewSale:
        cards = [card_shows.CardToSell(**card.model_dump()) for card in self.cards]
        return card_shows.NewSale(
            self.client_id, self.payment_method, self.total_cents, cards, self.buyer, self.fee_cents
        )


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
    place: str = Field(default="", max_length=120)
    start_cash_cents: int
    sales: list[LoggedSaleIn] = []
    buys: list[BookedBuyIn] = []


class PlanIn(BaseModel):
    name: str = Field(max_length=120)
    show_date: date
    place: str = Field(default="", max_length=120)


class TaxPlaceIn(BaseModel):
    """Where the show is. Both empty: the business's own state, at its usual rate."""

    state: str = Field(default="", max_length=2)
    place: str = Field(default="", max_length=80)


class NewPlanIn(PlanIn):
    client_id: str = ClientId


class StartIn(BaseModel):
    """``start_cash_cents`` left out: a shopping trip, without a cash box to count."""

    start_cash_cents: int | None = None


class BoughtCardIn(BaseModel):
    """``price_cents`` left out: the card shares the rest of the total."""

    description: str = Field(max_length=255)
    price_cents: int | None = None


class BuyIn(BaseModel):
    """Everything bought from one person. ``total_cents`` is what we pay for all of it. ``pile_count`` small cards for
    the low-value pile are a buy of their own, without ``cards``."""

    client_id: str = ClientId
    vendor: str = Field(default="", max_length=120)
    total_cents: int
    cards: list[BoughtCardIn] = []
    pile_count: int = Field(default=0, ge=0, le=1_000_000)
    payment: PaymentIn
    lot: str = Field(default="", max_length=120)

    def to_service(self) -> card_shows.NewBuy:
        cards = [card_shows.BoughtCard(card.description, card.price_cents) for card in self.cards]
        return card_shows.NewBuy(
            self.client_id, self.vendor, self.total_cents, cards, self.payment.to_service(), self.lot, self.pile_count
        )


class TradeIn(BaseModel):
    """Our cards for theirs. The cash on top is what we paid from the box, or what they paid into it: never both."""

    client_id: str = ClientId
    vendor: str = Field(default="", max_length=120)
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
    """Left out when the show has no cash box."""

    counted_cash_cents: int | None = None


class ChangeOut(BaseModel):
    """What it was before someone changed it."""

    at: datetime
    by: str
    was: str


def changes_of(row: CardShowSale | CardShowBuy) -> list[ChangeOut]:
    return [ChangeOut(**change) for change in json.loads(row.changes)]


class LineOut(BaseModel):
    card_id: int | None
    pile_id: int | None
    serial: str
    description: str
    count: int
    price_cents: int
    was_listed: bool
    paid_cents: int | None


class SaleOut(BaseModel):
    """The lines are without the tax. ``total_cents`` is what the buyer handed over."""

    client_id: str
    at: datetime
    buyer: str
    payment_method: str
    total_cents: int
    tax_cents: int
    fee_cents: int | None
    lines: list[LineOut]
    changes: list[ChangeOut]
    entry_id: int | None

    @classmethod
    def of(cls, sale: CardShowSale) -> SaleOut:
        lines = [
            LineOut(
                card_id=line.card_id,
                pile_id=line.pile_id,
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
            at=show_changes.time_of(sale) if sale.entry_id else as_utc(sale.created_at),
            buyer=sale.buyer,
            changes=changes_of(sale),
            entry_id=sale.entry_id,
            payment_method=sale.payment_method,
            total_cents=card_shows.sale_total_cents(sale),
            tax_cents=card_shows.sale_tax_cents(sale),
            fee_cents=sale.fee_cents,
            lines=lines,
        )


class BoughtCardOut(BaseModel):
    card_id: int
    description: str
    price_cents: int


class TradedCardOut(BaseModel):
    """``credit_cents`` is what the card counted for, with the sales tax in it."""

    card_id: int
    serial: str
    description: str
    was_listed: bool
    credit_cents: int


class BuyOut(BaseModel):
    """In a trade ``cards_out`` are our cards that went into it, ``price_cents`` is the cash we paid on top, and
    ``received_cents`` the cash they paid us."""

    client_id: str
    at: datetime
    changes: list[ChangeOut]
    vendor: str
    description: str
    price_cents: int
    received_cents: int
    pile_count: int
    payment_method: str
    partner: str
    personal_choice: str
    cards: list[BoughtCardOut]
    cards_out: list[TradedCardOut]
    lot: str
    entry_id: int

    @classmethod
    def of(cls, buy: CardShowBuy) -> BuyOut:
        return cls(
            client_id=buy.client_id,
            at=show_changes.time_of(buy),
            changes=changes_of(buy),
            pile_count=buy.pile_count,
            vendor=buy.vendor,
            description=buy.description,
            price_cents=buy.price_cents,
            received_cents=buy.received_cents,
            payment_method=buy.payment_method,
            partner=buy.partner,
            personal_choice=buy.personal_choice,
            cards=[
                BoughtCardOut(card_id=line.card_id, description=line.description, price_cents=line.debit_cents)
                for line in card_shows.bought_cards(buy)
            ],
            cards_out=[
                TradedCardOut(
                    card_id=card.id,
                    serial=card.serial,
                    description=card.description,
                    was_listed=card.serial in buy.listed_out.split(),
                    credit_cents=credit,
                )
                for card, credit in card_shows.trade_credits(buy)
            ],
            lot=card_shows.lot_of(object_session(buy), buy),
            entry_id=buy.entry_id,
        )


class DraftIn(BaseModel):
    """``content`` is what the screen has, and only the screen reads it. ``take_over`` goes on with one that was
    started on another device."""

    kind: show_drafts.DraftKind
    content: dict[str, Any]
    device_id: str = ClientId
    device: str = Field(max_length=40)
    take_over: bool = False


class DraftOut(BaseModel):
    """A sale, buy or trade someone hasn't finished typing."""

    client_id: str
    kind: str
    content: dict[str, Any]
    by: str
    device_id: str
    device: str

    @classmethod
    def of(cls, draft: CardShowDraft) -> DraftOut:
        return cls(
            client_id=draft.client_id,
            kind=draft.kind,
            content=json.loads(draft.content),
            by=(draft.user.display_name or draft.user.username) if draft.user else "",
            device_id=draft.device_id,
            device=draft.device,
        )


class ShowOut(BaseModel):
    id: int
    client_id: str
    name: str
    show_date: date
    place: str
    state: show_events.EventState
    tax_state: str
    tax_place: str
    tax: SalesTaxRuleOut  # so a show that goes offline still knows the tax
    start_cash_cents: int
    has_cash_box: bool
    lot: str  # filled in on every buy, unless someone types another one
    expected_cash_cents: int
    closed: bool
    counted_cash_cents: int | None
    entry_id: int | None
    sales: list[SaleOut]
    buys: list[BuyOut]
    drafts: list[DraftOut]

    @classmethod
    def of(cls, show: CardShow) -> ShowOut:
        return cls(
            id=show.id,
            client_id=show.client_id,
            name=show.name,
            show_date=show.show_date,
            place=show.place,
            state=show_events.state_of(show),
            tax_state=show.tax_state,
            tax_place=show.tax_place,
            tax=SalesTaxRuleOut.of(sales_tax.show_rule(object_session(show), show), show.tax_place),
            start_cash_cents=show.start_cash_cents,
            has_cash_box=show.has_cash_box,
            lot=card_shows.lot_name(object_session(show), show),
            expected_cash_cents=card_shows.expected_cash_cents(show),
            closed=show.closed_at is not None,
            counted_cash_cents=show.counted_cash_cents,
            entry_id=show.entry_id,
            sales=[SaleOut.of(sale) for sale in card_shows.standing_sales(show)],
            buys=[BuyOut.of(buy) for buy in card_shows.standing_buys(show)],
            drafts=[DraftOut.of(draft) for draft in show.drafts],
        )


@dataclass(frozen=True, kw_only=True)
class ShowResultsOut(show_results.Results):
    """See services/show_results.py."""

    show_id: int
    name: str
    show_date: date
    place: str
    state: show_events.EventState
    closed_at: datetime | None
    can_open_again: bool


@router.get("/open")
def open_show(session: DbSession, _user: CurrentUser) -> ShowOut | None:
    """The show that is open now, on any device, or null."""
    shows = card_shows.open_shows(session)
    return ShowOut.of(shows[0]) if shows else None


class ToWrapUpOut(BaseModel):
    """A show that is on, or a ``finished`` one that waits for the final OK."""

    show_id: int
    name: str
    show_date: date
    finished: bool


@router.get("/to-wrap-up")
def to_wrap_up(session: DbSession, _user: CurrentUser) -> list[ToWrapUpOut]:
    """What Home and Events remind us of: nothing of these shows is in the books yet."""
    return [
        ToWrapUpOut(show_id=show.id, name=show.name, show_date=show.show_date, finished=show.closed_at is not None)
        for show in show_posting.shows_to_wrap_up(session)
    ]


@router.get("/{show_id}/booking")
def booking(show_id: int, session: DbSession, _user: CurrentUser) -> show_booking.Booking:
    """What the show puts in the books, in plain words: the page with the final OK."""
    return show_booking.booking(session, card_shows.load_show(session, show_id))


class OkIn(BaseModel):
    """``version`` is that of the booking on the screen."""

    version: str = Field(max_length=40)


@router.post("/{show_id}/book")
def book(show_id: int, body: OkIn, session: DbSession, user: CurrentUser) -> show_booking.Booking:
    """The final OK, by any owner: everything goes into the books, or nothing."""
    show = card_shows.load_show(session, show_id)
    show_booking.book(session, user, show, body.version)
    session.commit()
    return show_booking.booking(session, show)


@router.post("", status_code=201)
def create(body: ShowIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = card_shows.open_show(
        session,
        user,
        client_id=body.client_id,
        name=body.name,
        show_date=body.show_date,
        place=body.place,
        start_cash_cents=body.start_cash_cents,
        logged=[sale.to_service() for sale in body.sales],
        booked=[card_shows.BookedBuy(**buy.model_dump()) for buy in body.buys],
    )
    session.commit()
    return ShowOut.of(show)


@router.post("/plan", status_code=201)
def plan(body: NewPlanIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """An event made ahead of time. Nothing can be sold or bought until it is started."""
    show = card_shows.plan_show(session, user, **body.model_dump())
    calendar_shows.plan_made(session, show)
    session.commit()
    return ShowOut.of(show)


@router.get("/{show_id}")
def get_show(show_id: int, session: DbSession, _user: CurrentUser) -> ShowOut:
    return ShowOut.of(card_shows.load_show(session, show_id))


@router.put("/{show_id}/tax-place")
def set_tax_place(show_id: int, body: TaxPlaceIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """Whose sales tax the show charges. Only before anything is sold or traded there."""
    show = card_shows.load_show(session, show_id)
    card_shows.set_tax_place(session, user, show, body.state, body.place)
    session.commit()
    return ShowOut.of(show)


@router.put("/{show_id}")
def change_plan(show_id: int, body: PlanIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = card_shows.load_show(session, show_id)
    card_shows.change_plan(session, user, show, **body.model_dump())
    calendar_shows.plan_changed(session, user, show)
    session.commit()
    return ShowOut.of(show)


@router.delete("/{show_id}")
def drop_plan(show_id: int, session: DbSession, user: CurrentUser) -> None:
    """Only a planned show that hasn't started."""
    calendar_shows.drop_plan(session, user, card_shows.load_show(session, show_id))
    session.commit()


@router.post("/{show_id}/start")
def start(show_id: int, body: StartIn, session: DbSession, user: CurrentUser) -> ShowOut:
    show = card_shows.load_show(session, show_id)
    card_shows.start_show(session, user, show, body.start_cash_cents)
    session.commit()
    return ShowOut.of(show)


@router.get("/{show_id}/results")
def results(show_id: int, session: DbSession, _user: CurrentUser) -> ShowResultsOut:
    """The figures of the stats page and of the animated recap (#235), worked out from the books each time."""
    show = card_shows.load_show(session, show_id)
    return ShowResultsOut(
        show_id=show.id,
        name=show.name,
        show_date=show.show_date,
        place=show.place,
        state=show_events.state_of(show),
        closed_at=show.closed_at and as_utc(show.closed_at),
        can_open_again=card_shows.last_show(session) is show,
        **vars(show_results.results(session, show)),
    )


@router.get("/{show_id}/table-fees")
def table_fees(show_id: int, session: DbSession, _user: CurrentUser) -> list[show_table_fee.TableFee]:
    """The expenses that may be this show's table fee, the nearest by date first."""
    return show_table_fee.suggestions(session, card_shows.load_show(session, show_id))


class TableFeeIn(BaseModel):
    entry_id: int | None


@router.put("/{show_id}/table-fee")
def link_table_fee(show_id: int, body: TableFeeIn, session: DbSession, user: CurrentUser) -> ShowResultsOut:
    """Links an expense that is in the books, or with null takes the link away."""
    show_table_fee.link(session, user, card_shows.load_show(session, show_id), body.entry_id)
    session.commit()
    return results(show_id, session, user)


def _save(
    session: Session, user: User, show_id: int, body: SaleIn | BuyIn | TradeIn, book: Callable, replaces: str | None
) -> ShowOut:
    """Book it, or with ``replaces`` book it in the place of the one with that id: all of it, or nothing."""
    show = card_shows.load_show(session, show_id)
    new = body.to_service()
    if replaces is None:
        book(session, user, show, new)
        show_drafts.booked(session, show, body.client_id)
    else:
        show_changes.change(
            session,
            user,
            show,
            old_id=replaces,
            new_id=body.client_id,
            book=lambda: book(session, user, show, new, correcting=True),
        )
    session.commit()
    return ShowOut.of(show)


@router.post("/{show_id}/sales")
def sell(show_id: int, body: SaleIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """The cards are marked sold at once. The books wait for the final OK."""
    return _save(session, user, show_id, body, card_shows.sell, None)


@router.put("/{show_id}/sales/{client_id}")
def change_sale(show_id: int, client_id: str, body: SaleIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """The corrected sale, with an id of its own, takes the place of this one. Also after the show is closed."""
    return _save(session, user, show_id, body, card_shows.sell, client_id)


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
    return _save(session, user, show_id, body, card_shows.buy, None)


@router.put("/{show_id}/buys/{client_id}")
def change_buy(show_id: int, client_id: str, body: BuyIn, session: DbSession, user: CurrentUser) -> ShowOut:
    return _save(session, user, show_id, body, card_shows.buy, client_id)


@router.post("/{show_id}/trades")
def trade(show_id: int, body: TradeIn, session: DbSession, user: CurrentUser) -> ShowOut:
    """Booked at once. It shows with the buys, and is undone like one."""
    return _save(session, user, show_id, body, card_shows.trade, None)


@router.put("/{show_id}/trades/{client_id}")
def change_trade(show_id: int, client_id: str, body: TradeIn, session: DbSession, user: CurrentUser) -> ShowOut:
    return _save(session, user, show_id, body, card_shows.trade, client_id)


@router.delete("/{show_id}/buys/{client_id}")
def undo_buy(show_id: int, client_id: str, session: DbSession, user: CurrentUser) -> ShowOut:
    """Takes the buy or trade out of the books, and its cards out of the inventory."""
    show = card_shows.load_show(session, show_id)
    card_shows.undo_buy(session, user, show, client_id)
    session.commit()
    return ShowOut.of(show)


@router.put("/{show_id}/drafts/{client_id}")
def save_draft(show_id: int, client_id: str, body: DraftIn, session: DbSession, user: CurrentUser) -> None:
    """Sent a moment after each change. The answer is empty: at a show the connection is slow."""
    show_drafts.save(session, user, card_shows.load_show(session, show_id), client_id=client_id, **dict(body))
    session.commit()


@router.delete("/{show_id}/drafts/{client_id}")
def drop_draft(show_id: int, client_id: str, device_id: str, session: DbSession, user: CurrentUser) -> None:
    show_drafts.drop(session, user, card_shows.load_show(session, show_id), client_id, device_id)
    session.commit()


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
