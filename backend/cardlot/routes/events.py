"""Event endpoints: /api/bookkeeping/events/<type>. Each records one money event and books its entry.

The response is the entry (as in /entries/:id) plus any cards created and any warnings for Jesse.
Set ``post_now`` to post at once (Jesse only); otherwise the entry waits as a Draft.
"""

from __future__ import annotations

import hashlib
from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field, field_validator

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Card, CardStatus, Channel, JournalEntry, LowValuePile, Sale
from ..permissions import Permission, require
from ..services import accounts as acct
from ..services import (
    expenses,
    mileage_legs,
    partners,
    pile_sales,
    problems,
    purchase_drafts,
    purchase_forms,
    purchases,
    sales,
)
from ..services.cards import load_card
from .bookkeeping import EntryOut, entry_detail
from .card_facts import CardFacts

router = APIRouter(prefix="/api/bookkeeping/events", tags=["bookkeeping events"])


# models.Owner.key: the services say which owners there are.
OwnerKey = Annotated[str, Field(max_length=20)]


class PaymentIn(BaseModel):
    method: acct.PaymentMethod
    partner: OwnerKey | None = None
    personal_choice: acct.PersonalPaymentChoice | None = None

    def to_service(self) -> purchases.Payment:
        return purchases.Payment(self.method, self.partner, self.personal_choice)


class NewCardIn(CardFacts):
    """``listed_date`` is for a card that is already up for sale: it comes in as Listed instead of Hold."""

    description: str = Field(max_length=255)
    price_cents: int
    group_count: int = 1
    sport: str = Field(default="", max_length=40)
    assigned_to: str = Field(default="", max_length=40)
    location: str = Field(default="", max_length=60)
    listed_price_cents: int | None = Field(default=None, ge=0)
    listed_date: date | None = None

    def to_service(self) -> purchases.NewCard:
        own_fields = {"description", "price_cents", "group_count", "sport", "assigned_to"}
        return purchases.NewCard(**self.model_dump(include=own_fields), details=self.model_dump(exclude=own_fields))


# eBay's page for a live listing. Cards listed on eBay's pretend site are never marked Listed, so this is the real one.
EBAY_ITEM_PAGE = "https://www.ebay.com/itm/"


class CardConsignmentOut(BaseModel):
    """Who it is with, or whose it is, and the fee: one of the two. ``direction`` "in" is someone else's card."""

    direction: str
    name: str
    fee_basis_points: int | None
    fee_per_card_cents: int | None

    @classmethod
    def of(cls, cards: Card | LowValuePile) -> CardConsignmentOut | None:
        deal = cards.consignment
        if deal is None:
            return None
        return cls(
            direction=deal.direction.value,
            name=deal.contact.name,
            fee_basis_points=deal.fee_basis_points,
            fee_per_card_cents=deal.fee_per_card_cents,
        )


class CardOut(CardFacts):
    id: int
    serial: str
    description: str
    status: str
    cost_cents: int
    purchase_fees_cents: int | None
    group_count: int
    lot: str
    purchase_date: date | None
    listed_price_cents: int | None
    seen_sold_price_cents: int | None
    listed_date: date | None
    sport: str
    assigned_to: str
    location: str
    times_shown: int
    # The eBay listing, kept for good once a card is listed (#228): its item number and the page to see it on.
    ebay_item_id: str = ""
    ebay_url: str = ""
    # "Auction, ends Sunday 8:00 PM", or "" when it's simply at a fixed price (#477). Only on the inventory's lists.
    ebay_how: str = ""
    consignment: CardConsignmentOut | None = None
    lowest_price_cents: int | None = None
    # The card show it came in or went out at, while that show waits to be wrapped up. Only on the inventory's lists.
    show_to_wrap_up: str = ""
    # The buyer whose payment it waits for (#272), so nobody sells it to someone else.
    waiting_for: str = ""
    has_front_photo: bool = False
    # The spreadsheet import it came in with (#481). Only on the inventory's lists.
    came_in_with: str = ""
    sold_on_ebay: bool = False  # sold there, waiting for the payout (#231)
    ebay_order_id: str = ""  # that order, while it waits
    # Columns of someone's own spreadsheet that have no field here (#433): their heading and their words.
    extra_fields: dict[str, str] = {}

    @classmethod
    def of(cls, card: Card) -> CardOut:
        return cls(
            id=card.id,
            serial=card.serial,
            description=card.description,
            status=card.status.value,
            cost_cents=card.cost_cents,
            purchase_fees_cents=card.purchase_fees_cents,
            group_count=card.group_count,
            lot=card.lot,
            purchase_date=card.purchase_date,
            listed_price_cents=card.listed_price_cents,
            seen_sold_price_cents=card.seen_sold_price_cents,
            listed_date=card.listed_date,
            sport=card.sport,
            assigned_to=card.assigned_to,
            location=card.location,
            times_shown=card.times_shown,
            ebay_item_id=card.ebay_item_id,
            sold_on_ebay=bool(card.ebay_order_id) and card.status != CardStatus.SOLD,
            ebay_order_id=card.ebay_order_id if card.status != CardStatus.SOLD else "",
            ebay_url=f"{EBAY_ITEM_PAGE}{card.ebay_item_id}" if card.ebay_item_id else "",
            consignment=CardConsignmentOut.of(card),
            lowest_price_cents=card.lowest_price_cents,
            extra_fields=card.extra_fields or {},
            **{name: getattr(card, name) for name in CardFacts.model_fields},
        )


class EventOut(BaseModel):
    entry: EntryOut
    cards: list[CardOut] = []
    warnings: list[str] = []


class EventIn(BaseModel):
    entry_date: date
    reference: str
    post_now: bool = False


class PurchaseIn(EventIn):
    cards: list[NewCardIn]
    cards_total_cents: int
    payment: PaymentIn
    shipping_cents: int = 0
    sales_tax_cents: int = 0
    vendor_id: int | None = None
    channel: Channel = Channel.NONE
    lot: str = Field(default="", max_length=120)
    # Made by the screen when the form opens. Sent again with the same one, the purchase isn't booked twice.
    client_id: str | None = Field(default=None, min_length=8, max_length=60)

    @field_validator("channel")
    @classmethod
    def _bought_there(cls, channel: Channel) -> Channel:
        if channel.place_id is not None:
            raise ValueError("A place of your own is only for selling.")
        return channel

    def fingerprint(self) -> str:
        """Without the lot: the screen numbers the next one when it saves again."""
        contents = self.model_dump_json(exclude={"client_id", "lot", "post_now"})
        return hashlib.sha256(contents.encode()).hexdigest()


class TradedCardIn(BaseModel):
    card_id: int
    credit_cents: int


class TradeIn(EventIn):
    cards_out: list[TradedCardIn]
    cards_in: list[NewCardIn]
    # The cash on top: only one of the two.
    cash_paid_cents: int = 0
    cash_received_cents: int = 0
    cash_method: acct.PaymentMethod = acct.PaymentMethod.BANK
    # A store or dealer that sells our cards on: no sales tax.
    to_reseller: bool = False
    store_id: int | None = None
    # As on a purchase.
    client_id: str | None = Field(default=None, min_length=8, max_length=60)

    def fingerprint(self) -> str:
        contents = self.model_dump_json(exclude={"client_id", "post_now"})
        return hashlib.sha256(contents.encode()).hexdigest()


class GradingIn(EventIn):
    card_ids: list[int]
    fee_per_card_cents: int
    shipping_and_insurance_cents: int = 0
    payment: PaymentIn
    # With a grader, the submission shows on the At grader page.
    grader: str = Field(default="", max_length=20)
    expected_return: date | None = None


@router.post("/purchase")
def purchase(body: PurchaseIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B1 A and B: a normal purchase or a bulk lot (cards with group_count > 1)."""
    if body.client_id:
        earlier = purchase_forms.saved_before(session, user, body.client_id, body.fingerprint())
        if earlier:
            return _purchase_out(earlier)
    result = purchases.record_purchase(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        cards=[card.to_service() for card in body.cards],
        cards_total_cents=body.cards_total_cents,
        payment=body.payment.to_service(),
        shipping_cents=body.shipping_cents,
        sales_tax_cents=body.sales_tax_cents,
        vendor_id=body.vendor_id,
        channel=body.channel,
        lot=body.lot.strip(),
        post_now=body.post_now,
    )
    if body.client_id:
        purchase_forms.remember(session, body.client_id, body.fingerprint(), result.entry)
        purchase_drafts.mark_saved(session, body.client_id)
    session.commit()
    return _purchase_out(result)


def _purchase_out(result: purchases.PurchaseResult) -> EventOut:
    return EventOut(
        entry=entry_detail(result.entry), cards=[CardOut.of(c) for c in result.cards], warnings=result.warnings
    )


@router.post("/trade")
def trade(body: TradeIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B1 D: our cards for theirs, with cash on top either way."""
    if body.client_id:
        earlier = purchase_forms.saved_before(session, user, body.client_id, body.fingerprint(), "trade")
        if earlier:
            went_out = {card.card_id for card in body.cards_out}
            came_in = [CardOut.of(c) for c in earlier.cards if c.id not in went_out]
            return EventOut(entry=entry_detail(earlier.entry), cards=came_in)
    result = purchases.record_trade(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        cards_out=[purchases.TradedCard(card.card_id, card.credit_cents) for card in body.cards_out],
        cards_in=[card.to_service() for card in body.cards_in],
        cash_paid_cents=body.cash_paid_cents,
        cash_received_cents=body.cash_received_cents,
        cash_method=body.cash_method,
        to_reseller=body.to_reseller,
        store_id=body.store_id,
        post_now=body.post_now,
    )
    if body.client_id:
        purchase_forms.remember(session, body.client_id, body.fingerprint(), result.entry)
    session.commit()
    return EventOut(entry=entry_detail(result.entry), cards=[CardOut.of(c) for c in result.cards])


@router.post("/grading")
def grading(body: GradingIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B1 E: send cards to PSA, Beckett or SGC."""
    entry = purchases.send_to_grader(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        card_ids=body.card_ids,
        fee_per_card_cents=body.fee_per_card_cents,
        shipping_and_insurance_cents=body.shipping_and_insurance_cents,
        payment=body.payment.to_service(),
        grader=body.grader,
        expected_return=body.expected_return,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


class SaleOut(BaseModel):
    sale_id: int
    tax_cents: int
    entry: EntryOut
    sale_item_ids: list[int]


class SoldCardIn(BaseModel):
    card_id: int
    price_cents: int


class PileCardsIn(BaseModel):
    """Low-value cards sold by count, with one price for all of them."""

    count: int
    price_cents: int
    description: str = Field(default="", max_length=120)
    pile_id: int | None = None


class DirectSaleIn(EventIn):
    cards: list[SoldCardIn]
    from_pile: list[PileCardsIn] = []
    payment_method: acct.PaymentMethod
    buyer_state: str
    shipping_cents: int = 0
    buyer_id: int | None = None
    fee_cents: int | None = None  # what PayPal or Venmo kept; leave out when not known yet (#272)
    place_id: int | None = None  # one of our own places to sell (#493); it says itself where its money goes


class FeeIn(BaseModel):
    fee_cents: int
    entry_date: date
    post_now: bool = False


# What should be in the box says what was paid for the cards bought at the show, and here the screen sends it.
EXPECTED_CASH = "count a cash box against what should be in it"


class ShowSaleIn(BaseModel):
    card_id: int
    price_cents: int
    payment_method: acct.PaymentMethod
    buyer_state: str = ""  # empty: the business's own state


class ShowSalesIn(EventIn):
    sales: list[ShowSaleIn]
    expected_cash_cents: int
    counted_cash_cents: int


class CancelIn(BaseModel):
    entry_date: date
    post_now: bool = False


class ItemRefundIn(BaseModel):
    sale_item_id: int
    amount_cents: int


class PileRefundIn(BaseModel):
    """``cards_back`` of the low-value cards sold are in the pile again."""

    pile_item_id: int
    amount_cents: int = 0
    cards_back: int = 0


class RefundIn(CancelIn):
    refunds: list[ItemRefundIn]
    pile_refunds: list[PileRefundIn] = []
    shipping_refund_cents: int = 0
    card_coming_back: bool = True
    fee_returned_cents: int = 0
    dispute_fee_cents: int = 0


class ReturnReceivedIn(CancelIn):
    condition_ok: bool


class PileReturnedIn(CancelIn):
    cards_back: int


class WriteOffIn(CancelIn):
    card_id: int
    reason: str


class WriteOffSeveralIn(CancelIn):
    card_ids: list[int] = Field(min_length=1, max_length=2000)
    reason: str = Field(max_length=100)
    given_away: bool = False


class WrittenOffOut(BaseModel):
    """Serials. ``left_out`` are sold, already gone, at the grader, or have no cost. ``listed`` may still be on eBay."""

    entry: EntryOut
    cards: list[str]
    cost_cents: int
    left_out: list[str]
    listed: list[str]


@router.post("/direct-sale")
def direct_sale(body: DirectSaleIn, session: DbSession, user: CurrentUser) -> SaleOut:
    """B4 A: a paid DM sale. A buyer in a state where we collect gets its sales tax on top (services/sales_tax.py)."""
    sale = pile_sales.record_direct_sale(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        cards=[sales.SoldCard(card.card_id, card.price_cents) for card in body.cards],
        from_pile=[pile_sales.PileCards(**each.model_dump()) for each in body.from_pile],
        payment_method=body.payment_method,
        buyer_state=body.buyer_state,
        shipping_cents=body.shipping_cents,
        buyer_id=body.buyer_id,
        post_now=body.post_now,
        fee_cents=body.fee_cents,
        place_id=body.place_id,
    )
    session.commit()
    return SaleOut(
        sale_id=sale.id,
        tax_cents=sale.tax_cents,
        entry=entry_detail(_entry(session, sale.entry_id)),
        sale_item_ids=[item.id for item in sale.items],
    )


@router.post("/sales/{sale_id}/fee")
def add_sale_fee(sale_id: int, body: FeeIn, session: DbSession, user: CurrentUser) -> dict[str, int | None]:
    """The PayPal or Venmo fee of a sale saved without it (#272, part 5). Booked once."""
    sale = session.get(Sale, sale_id)
    if sale is None:
        raise NotFound(f"There is no sale number {sale_id}.")
    entry = sales.add_fee(session, user, sale, body.fee_cents, body.entry_date, body.post_now)
    session.commit()
    return {"entry_id": entry.id if entry else None}


@router.post("/show-sales")
def show_sales(body: ShowSalesIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B4 B: close a show. One summary entry; over or short cash goes to 9000."""
    require(user, EXPECTED_CASH, Permission.SEE_COST)
    entry = sales.record_show_sales(
        session,
        user,
        show_date=body.entry_date,
        reference=body.reference,
        sales=[sales.ShowSale(s.card_id, s.price_cents, s.payment_method, s.buyer_state) for s in body.sales],
        expected_cash_cents=body.expected_cash_cents,
        counted_cash_cents=body.counted_cash_cents,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


class ShowCashCountIn(EventIn):
    expected_cash_cents: int
    counted_cash_cents: int


@router.post("/show-cash-count")
def show_cash_count(body: ShowCashCountIn, session: DbSession, user: CurrentUser) -> EventOut | None:
    """B1 C: close a buying show. Over or short goes to 9000; returns null when the count matches."""
    require(user, EXPECTED_CASH, Permission.SEE_COST)
    entry = sales.record_show_cash_count(
        session,
        user,
        show_date=body.entry_date,
        reference=body.reference,
        expected_cash_cents=body.expected_cash_cents,
        counted_cash_cents=body.counted_cash_cents,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry)) if entry else None


@router.post("/sales/{sale_id}/cancel")
def cancel_sale(sale_id: int, body: CancelIn, session: DbSession, user: CurrentUser) -> EventOut:
    entry = problems.cancel_sale(session, user, sale_id=sale_id, entry_date=body.entry_date, post_now=body.post_now)
    session.commit()
    return EventOut(entry=entry_detail(entry))


@router.post("/sales/{sale_id}/refund")
def refund_sale(sale_id: int, body: RefundIn, session: DbSession, user: CurrentUser) -> EventOut | None:
    """B5: refund (card back or not), lost in the mail, chargeback (with dispute_fee_cents), partial refund.
    Returns null when nothing is booked: someone else's low-value cards came back after a part of their money did."""
    entry = problems.refund_sale(
        session,
        user,
        sale_id=sale_id,
        entry_date=body.entry_date,
        refunds=[problems.ItemRefund(r.sale_item_id, r.amount_cents) for r in body.refunds],
        pile_refunds=[problems.PileRefund(r.pile_item_id, r.amount_cents, r.cards_back) for r in body.pile_refunds],
        shipping_refund_cents=body.shipping_refund_cents,
        card_coming_back=body.card_coming_back,
        fee_returned_cents=body.fee_returned_cents,
        dispute_fee_cents=body.dispute_fee_cents,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry)) if entry else None


@router.post("/sale-items/{sale_item_id}/return-received")
def return_received(
    sale_item_id: int, body: ReturnReceivedIn, session: DbSession, user: CurrentUser
) -> EventOut | None:
    """Returns null when nothing is booked: our card came back damaged (its cost stays in 5000), someone
    else's card came back, or one that cost nothing."""
    entry = problems.return_received(
        session,
        user,
        sale_item_id=sale_item_id,
        condition_ok=body.condition_ok,
        entry_date=body.entry_date,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry)) if entry else None


@router.post("/sale-pile-items/{pile_item_id}/returned")
def pile_cards_returned(
    pile_item_id: int, body: PileReturnedIn, session: DbSession, user: CurrentUser
) -> EventOut | None:
    """Low-value cards that eBay sold by count are back in their pile. Returns null when there is nothing to book."""
    entry = problems.pile_cards_returned(
        session,
        user,
        pile_item_id=pile_item_id,
        cards_back=body.cards_back,
        entry_date=body.entry_date,
        post_now=body.post_now,
    )
    session.commit()
    return EventOut(entry=entry_detail(entry)) if entry else None


@router.post("/write-off")
def write_off(body: WriteOffIn, session: DbSession, user: CurrentUser) -> EventOut:
    entry = problems.write_off_card(
        session, user, card_id=body.card_id, reason=body.reason, entry_date=body.entry_date, post_now=body.post_now
    )
    session.commit()
    return EventOut(entry=entry_detail(entry))


@router.post("/write-off/several")
def write_off_several(body: WriteOffSeveralIn, session: DbSession, user: CurrentUser) -> WrittenOffOut:
    """Cards that are lost or damaged, or were given away. The ones that can't be are left out, and named."""
    done = problems.write_off_cards(
        session,
        user,
        card_ids=body.card_ids,
        reason=body.reason,
        entry_date=body.entry_date,
        given_away=body.given_away,
        post_now=body.post_now,
    )
    session.commit()
    return WrittenOffOut(
        entry=entry_detail(done.entry),
        cards=[card.serial for card in done.cards],
        cost_cents=done.entry.debit_total_cents,
        left_out=[card.serial for card in done.left_out],
        listed=[card.serial for card in done.listed],
    )


def _entry(session: DbSession, entry_id: int | None) -> JournalEntry:
    return session.get(JournalEntry, entry_id)


class ExpenseIn(EventIn):
    category: str  # the key of an ExpenseKind
    amount_cents: int
    payment: PaymentIn
    sales_tax_cents: int = 0
    vendor_id: int | None = None
    description: str = ""


class TripIn(BaseModel):
    trip_date: date
    miles: Decimal
    rate_cents_per_mile: Decimal
    parking_cents: int = 0
    tolls_cents: int = 0
    purpose: str = ""


class MileageIn(BaseModel):
    """``leg_ids``: the Mileage log's legs these trips come from (issue 76). They are marked paid with the entry,
    so none is paid twice; all must be this partner's and not yet posted, or nothing is booked."""

    entry_date: date
    partner: OwnerKey
    trips: list[TripIn]
    post_now: bool = False
    leg_ids: list[int] = []


class OtherIncomeIn(EventIn):
    kind: expenses.OtherIncomeKind
    amount_cents: int
    received_by: acct.PaymentMethod = acct.PaymentMethod.BANK


class ContributionIn(BaseModel):
    entry_date: date
    partner: OwnerKey
    contribution_type: partners.ContributionType
    value_cents: int
    how_valued: str
    post_now: bool = False


class ContributionsIn(BaseModel):
    """Money from several partners at once, by partner."""

    entry_date: date
    contribution_type: partners.ContributionType
    amounts: dict[OwnerKey, int]
    how_valued: str
    post_now: bool = False


class ContributionChange(BaseModel):
    entry_date: date
    partner: OwnerKey
    contribution_type: partners.ContributionType
    value_cents: int
    how_valued: str


class ContributionOut(BaseModel):
    entry_id: int
    entry_date: date
    status: str
    partner: str
    contribution_type: str
    value_cents: int
    how_valued: str


class CardContributionIn(BaseModel):
    entry_date: date
    partner: OwnerKey
    cards: list[NewCardIn]
    how_valued: str
    post_now: bool = False


class DrawIn(BaseModel):
    entry_date: date
    partner: OwnerKey
    amount_cents: int
    agreement_note: str


class PayBackIn(BaseModel):
    entry_date: date
    partner: OwnerKey
    amount_cents: int
    post_now: bool = False


class TransferIn(BaseModel):
    entry_date: date
    from_account_id: int
    to_account_id: int
    amount_cents: int
    post_now: bool = False


@router.post("/expense")
def expense(body: ExpenseIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B6 A: the category picks the account; unknown goes to 9000."""
    entry = expenses.record_expense(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        category=body.category,
        amount_cents=body.amount_cents,
        payment_method=body.payment.method,
        partner=body.payment.partner,
        personal_choice=body.payment.personal_choice,
        sales_tax_cents=body.sales_tax_cents,
        vendor_id=body.vendor_id,
        description=body.description,
        post_now=body.post_now,
    )
    return _done(session, entry)


@router.post("/mileage")
def mileage(body: MileageIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B6 B: post one partner's trips for the month, owed to them in 2220."""
    trips = [expenses.Trip(**trip.model_dump()) for trip in body.trips]
    legs = mileage_legs.legs_to_post(session, body.leg_ids, body.partner) if body.leg_ids else []
    entry = expenses.post_monthly_mileage(
        session, user, entry_date=body.entry_date, partner=body.partner, trips=trips, post_now=body.post_now
    )
    mileage_legs.mark_paid(legs, entry)
    return _done(session, entry)


@router.post("/other-income")
def other_income(body: OtherIncomeIn, session: DbSession, user: CurrentUser) -> EventOut:
    entry = expenses.record_other_income(
        session,
        user,
        entry_date=body.entry_date,
        reference=body.reference,
        kind=body.kind,
        amount_cents=body.amount_cents,
        received_by=body.received_by,
        post_now=body.post_now,
    )
    return _done(session, entry)


@router.post("/contribution")
def contribution(body: ContributionIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B6 C: cash, equipment, computer or services put in by a partner."""
    entry = partners.record_contribution(session, user, **body.model_dump())
    return _done(session, entry)


@router.get("/contributions")
def list_contributions(session: DbSession, _user: CurrentUser) -> list[ContributionOut]:
    """What the partners put in, newest first, without their own cards."""
    return [
        ContributionOut(
            entry_id=each.entry.id,
            entry_date=each.entry.entry_date,
            status=each.entry.status.value,
            partner=each.partner,
            contribution_type=each.contribution_type.value,
            value_cents=each.value_cents,
            how_valued=each.how_valued,
        )
        for each in partners.contributions(session)
    ]


@router.post("/contributions")
def contributions(body: ContributionsIn, session: DbSession, user: CurrentUser) -> list[EntryOut]:
    entries = partners.record_contributions(session, user, **body.model_dump())
    session.commit()
    return [entry_detail(entry) for entry in entries]


@router.put("/contributions/{entry_id}")
def change_contribution(entry_id: int, body: ContributionChange, session: DbSession, user: CurrentUser) -> EventOut:
    """Returns the entry that holds the changes: a new one when the old one was already posted."""
    return _done(session, partners.change_contribution(session, user, entry_id, **body.model_dump()))


@router.delete("/contributions/{entry_id}")
def undo_contribution(entry_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    partners.undo_contribution(session, user, entry_id)
    session.commit()
    return {"undone": True}


@router.post("/contribution-cards")
def contribution_cards(body: CardContributionIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B6 C, type Cards. ``price_cents`` is what the partner paid for the card. The cards come back in the
    order they were sent."""
    entry = partners.contribute_cards(
        session,
        user,
        entry_date=body.entry_date,
        partner=body.partner,
        cards=[card.to_service() for card in body.cards],
        how_valued=body.how_valued,
        post_now=body.post_now,
    )
    session.commit()
    created = [load_card(session, line.card_id) for line in entry.lines if line.card_id is not None]
    return EventOut(entry=entry_detail(entry), cards=[CardOut.of(card) for card in created])


@router.post("/draw")
def draw(body: DrawIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B6 C: Jesse only, posted at once, with a note that all three agreed."""
    entry = partners.record_draw(session, user, **body.model_dump())
    return _done(session, entry)


@router.post("/pay-back")
def pay_back(body: PayBackIn, session: DbSession, user: CurrentUser) -> EventOut:
    entry = partners.pay_back_partner(session, user, **body.model_dump())
    return _done(session, entry)


@router.post("/transfer")
def transfer(body: TransferIn, session: DbSession, user: CurrentUser) -> EventOut:
    """B7 C, B1 C: between bank, PayPal, Venmo and cash on hand."""
    entry = partners.record_transfer(session, user, **body.model_dump())
    return _done(session, entry)


def _done(session: DbSession, entry: JournalEntry) -> EventOut:
    session.commit()
    return EventOut(entry=entry_detail(entry))
