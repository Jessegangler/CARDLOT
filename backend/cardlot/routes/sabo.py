"""Sabo's eBay selling assistant: /api/sabo. Check a batch of cards against eBay, then list one with a click.

Sabo recommends and a person decides: nothing goes on eBay without POST /api/sabo/listings.
"""

from __future__ import annotations

from dataclasses import asdict, fields
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import select

from ..deps import CurrentUser, DbSession, is_online
from ..ebay import EbayClient
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardPhoto, PhotoSide, User
from ..permissions import Permission, may, require
from ..services import (
    business,
    card_photos,
    double_sales,
    ebay_account,
    ebay_ending,
    ebay_health,
    ebay_listing,
    ebay_listing_match,
    ebay_orders,
    ebay_several,
    ebay_terms,
    listed_prices,
    price_check,
    sabo_watches,
    sat_too_long,
    shipping,
    still_live,
    table_prices,
)
from ..services.kept_files import AS_IT_SAYS, shown_type
from .events import CardOut

router = APIRouter(prefix="/api/sabo", tags=["sabo"])


class EbayStatusOut(BaseModel):
    """``environment`` is empty until the eBay keys are set on the server. ``comes_back``: after the sign-in eBay sends
    the browser to CARDLOT itself, so nobody has to paste an address."""

    environment: str
    connected: bool
    ready_to_list: bool
    comes_back: bool


class SignInOut(BaseModel):
    url: str


class FinishSignInIn(BaseModel):
    address: str = Field(max_length=8000)


class ListingSettingsIn(BaseModel):
    payment_policy_id: str = Field(min_length=1, max_length=40)
    return_policy_id: str = Field(min_length=1, max_length=40)
    shipping_policy_id: str = Field(min_length=1, max_length=40)
    zip_code: str = ""


class PriceCheckIn(BaseModel):
    card_ids: list[int] = Field(min_length=1, max_length=price_check.MAX_CARDS_PER_CHECK)


class BuyCheckIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    asked_cents: int = Field(gt=0)


class SeenSoldIn(BaseModel):
    """``price_cents`` null clears it."""

    price_cents: int | None = Field(default=None, gt=0)


class HowIn(BaseModel):
    """``price_cents``: the fixed price, or what the auction starts at. See services/ebay_terms.py for the rest."""

    price_cents: int
    sell_as: ebay_terms.SellAs = ebay_terms.SellAs.FIXED_PRICE
    takes_offers: bool = False
    lowest_offer_cents: int | None = None
    days: int = ebay_terms.USUAL_DAYS
    reserve_cents: int | None = None
    buy_now_cents: int | None = None
    starts_at: AwareDatetime | None = None
    # One of the seller's other shipping policies, for this listing only; blank uses the usual one.
    shipping_policy_id: str = Field(default="", max_length=40)


class ListingIn(HowIn):
    card_id: int
    quantity: int = 1  # of a group of the same card, each at ``price_cents``
    is_usual: bool = False  # the form starts this way from now on
    condition: ebay_listing.Condition = ebay_listing.Condition.NEAR_MINT


class LotIn(HowIn):
    card_ids: list[int] = Field(max_length=ebay_several.MOST_IN_A_LOT)
    title: str = Field(max_length=200)


class ChoiceIn(BaseModel):
    card_id: int
    price_cents: int


class ChoicesIn(BaseModel):
    cards: list[ChoiceIn] = Field(max_length=ebay_several.MOST_CHOICES)
    title: str = Field(max_length=200)
    condition: ebay_listing.Condition = ebay_listing.Condition.NEAR_MINT  # eBay wants one for all
    starts_at: AwareDatetime | None = None
    shipping_policy_id: str = Field(default="", max_length=40)


@router.get("/ebay")
def ebay_status(request: Request, session: DbSession, _user: CurrentUser) -> EbayStatusOut:
    ebay = request.app.state.ebay
    connected = ebay_account.connection(session, ebay) if ebay else None
    return EbayStatusOut(
        environment=ebay.environment if ebay else "",
        connected=connected is not None,
        ready_to_list=ebay_account.is_ready(connected),
        comes_back=is_online(request),
    )


class SignInIn(BaseModel):
    """``basic``: ask only for what listing needs, after eBay refused the full sign-in."""

    basic: bool = False
    # Everything but the newest permissions: seeing claims for lost mail and the seller's own listings.
    without_claims: bool = False
    # Everything but those and cancelling orders.
    without_cancelling: bool = False


@router.post("/ebay/sign-in")
def start_sign_in(request: Request, session: DbSession, user: CurrentUser, body: SignInIn | None = None) -> SignInOut:
    """eBay's page to open. Jesse only. It asks for every permission at once, so Jesse signs in only once."""
    asked = body or SignInIn()
    url = ebay_account.sign_in_url(session, _ebay(request), user, **asked.model_dump())
    session.commit()
    return SignInOut(url=url)


@router.post("/ebay/finish")
def finish_sign_in(body: FinishSignInIn, request: Request, session: DbSession, user: CurrentUser) -> EbayStatusOut:
    ebay_account.finish_sign_in(session, _ebay(request), user, body.address)
    session.commit()
    ebay_health.look_now.set()  # a problem with the old sign-in goes away at once
    return ebay_status(request, session, user)


@router.get("/ebay/listing-choices")
def listing_choices(request: Request, session: DbSession, _user: CurrentUser) -> dict:
    """The policies saved on eBay: ``{payment, returns, shipping: [{id, name}], has_location}``."""
    return asdict(ebay_account.listing_choices(session, _ebay(request)))


@router.put("/ebay/listing-settings")
def save_listing_settings(
    body: ListingSettingsIn, request: Request, session: DbSession, user: CurrentUser
) -> EbayStatusOut:
    ebay_account.save_listing_settings(
        session,
        _ebay(request),
        user,
        payment=body.payment_policy_id,
        returns=body.return_policy_id,
        shipping=body.shipping_policy_id,
        zip_code=body.zip_code.strip(),
    )
    session.commit()
    return ebay_status(request, session, user)


@router.get("/ebay/required-details")
def required_details(request: Request, session: DbSession, _user: CurrentUser) -> dict[str, list[str] | None]:
    """The item specifics eBay requires on a sports card, for a form that has no saved card yet. ``required`` is null
    until eBay has answered once."""
    required = ebay_listing.required_details(session, request.app.state.ebay)
    session.commit()  # keeps eBay's list for a day
    return {"required": required}


class MatchPickIn(BaseModel):
    ebay_item_id: str = Field(pattern=ebay_listing_match.ITEM_NUMBER)
    card_id: int


class ConfirmMatchesIn(BaseModel):
    picks: list[MatchPickIn] = Field(min_length=1, max_length=ebay_listing_match.MOST_PICKS)


class SkipListingIn(BaseModel):
    ebay_item_id: str = Field(pattern=ebay_listing_match.ITEM_NUMBER)
    skipped: bool


@router.post("/ebay/matches")
def match_listings(request: Request, session: DbSession, user: CurrentUser) -> ebay_listing_match.Matches:
    """Read our own live listings from eBay and match them to the cards (#474). Those whose Custom Label is a card's
    serial are saved right away; the rest wait for a person. Changes nothing on eBay."""
    return ebay_listing_match.match_listings(session, _ebay(request), user)


@router.post("/ebay/matches/confirm")
def confirm_matches(
    body: ConfirmMatchesIn, request: Request, session: DbSession, user: CurrentUser
) -> ebay_listing_match.Matches:
    """The cards a person picked for these listings. All are saved or none, and the lists come back as they are now."""
    picks = {pick.ebay_item_id: pick.card_id for pick in body.picks}
    return ebay_listing_match.confirm(session, _ebay(request), user, picks)


@router.put("/ebay/matches/skipped")
def skip_listing(body: SkipListingIn, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    ebay_listing_match.skip(session, user, body.ebay_item_id, body.skipped)
    session.commit()
    return {"skipped": body.skipped}


@router.post("/price-checks")
def check_prices(body: PriceCheckIn, request: Request, session: DbSession, _user: CurrentUser) -> dict:
    """What each card goes for on eBay and whether to sell it. See services/price_check.py for the fields; each
    check also says which ``photos`` the card has."""
    found = {card.id: card for card in session.scalars(select(Card).where(Card.id.in_(body.card_ids)))}
    cards = [found[card_id] for card_id in dict.fromkeys(body.card_ids) if card_id in found]
    results = asdict(price_check.check_prices(session, request.app.state.ebay, cards))
    photos = session.execute(select(CardPhoto.card_id, CardPhoto.side).where(CardPhoto.card_id.in_(found))).all()
    for check in results["checks"]:
        check["photos"] = [side for card_id, side in photos if card_id == check["card_id"]]
    return results


@router.post("/buy-check")
def check_buy(body: BuyCheckIn, session: DbSession, _user: CurrentUser) -> table_prices.BuyCheck:
    """Whether to buy a card at what they ask for it at the table (#153). Saves nothing."""
    return table_prices.check_buy(session, body.title, body.asked_cents)


@router.post("/table-prices")
def show_table_prices(body: PriceCheckIn, session: DbSession, _user: CurrentUser) -> list[table_prices.TablePrice]:
    """What to ask for each card at a show, and the lowest to take (#153)."""
    cards = session.scalars(select(Card).where(Card.id.in_(body.card_ids))).all()
    return table_prices.table_prices(session, cards)


@router.put("/cards/{card_id}/seen-sold")
def save_seen_sold(card_id: int, body: SeenSoldIn, session: DbSession, user: CurrentUser) -> dict:
    """The sold price a person looked up on eBay. Check the card again to see the advice change."""
    require(user, "save sold prices", Permission.EDIT_CARDS)
    card = _card(session, card_id)
    card.seen_sold_price_cents = body.price_cents
    card.seen_sold_on = business.today(session) if body.price_cents else None
    session.commit()
    return {"card_id": card.id, "price_cents": card.seen_sold_price_cents}


@router.put("/cards/{card_id}/photos/{side}")
async def save_photo(
    card_id: int, side: PhotoSide, file: UploadFile, request: Request, session: DbSession, user: CurrentUser
) -> dict:
    """The front or back picture: JPEG, PNG, WebP or HEIC (kept as JPEG), up to 12 MB. It replaces the old one."""
    data = await file.read(card_photos.MAX_PHOTO_BYTES + 1)
    card_photos.save_photo(session, user, _card(session, card_id), side, data, request.app.state.files_dir)
    session.commit()
    return {"card_id": card_id, "side": side}


@router.get("/cards/{card_id}/photos/{side}")
def get_photo(card_id: int, side: PhotoSide, request: Request, session: DbSession, _user: CurrentUser) -> FileResponse:
    photo = card_photos.photos_of(session, card_id).get(side)
    if photo is None:
        raise NotFound(f"Card {card_id} has no {side.value} photo.")
    path = card_photos.photo_path(photo, request.app.state.files_dir)
    return FileResponse(path, media_type=shown_type(photo.content_type), headers=AS_IT_SAYS)


@router.post("/listings", status_code=201)
def list_card(body: ListingIn, request: Request, session: DbSession, user: CurrentUser) -> dict:
    """Put the card up for sale on eBay: ``{listing_id, url, price_cents, is_test, how}``. The card becomes Listed."""
    card = _card(session, body.card_id)
    files_dir = request.app.state.files_dir
    listed = ebay_listing.list_card(
        session,
        _ebay(request),
        user,
        card,
        _terms(body),
        body.condition,
        files_dir,
        body.shipping_policy_id,
        is_usual=body.is_usual,
    )
    return asdict(listed)


def _terms(body: HowIn) -> ebay_terms.Terms:
    names = {field.name for field in fields(ebay_terms.Terms)}
    return ebay_terms.Terms(**{name: value for name, value in body if name in names})


@router.post("/lots", status_code=201)
def list_lot(body: LotIn, request: Request, session: DbSession, user: CurrentUser) -> dict:
    """Put several cards up as one lot, for one price or in one auction. Answers as for one card."""
    cards = [_card(session, card_id) for card_id in body.card_ids]
    files_dir = request.app.state.files_dir
    listed = ebay_several.list_lot(
        session, _ebay(request), user, cards, body.title, _terms(body), files_dir, body.shipping_policy_id
    )
    return asdict(listed)


@router.post("/choices", status_code=201)
def list_choices(body: ChoicesIn, request: Request, session: DbSession, user: CurrentUser) -> dict:
    """Put several cards up in one listing where buyers pick theirs, each at its own price. ``price_cents`` in the
    answer is the lowest."""
    listed = ebay_several.list_choices(
        session,
        _ebay(request),
        user,
        [ebay_several.Choice(_card(session, each.card_id), each.price_cents) for each in body.cards],
        body.title,
        body.condition,
        request.app.state.files_dir,
        body.shipping_policy_id,
        body.starts_at,
    )
    return asdict(listed)


@router.post("/listing-fees")
def listing_fees(
    body: ListingIn, request: Request, session: DbSession, user: CurrentUser
) -> list[ebay_listing.ListingFee]:
    """What eBay will charge for putting this up, besides its share of the sale. Nothing goes up for sale."""
    card, files_dir = _card(session, body.card_id), request.app.state.files_dir
    return ebay_listing.listing_fees(
        session, _ebay(request), user, card, _terms(body), body.condition, files_dir, body.shipping_policy_id
    )


@router.get("/cards/{card_id}/listing-preview")
def listing_preview(card_id: int, request: Request, session: DbSession, _user: CurrentUser) -> dict:
    """What would go to eBay for this card, and ``missing``: what to fix first (#227). Sends nothing to eBay, so it
    works before eBay is connected, for listing by hand."""
    preview = ebay_listing.listing_preview(session, request.app.state.ebay, _card(session, card_id))
    session.commit()  # keeps eBay's list of required details for a day
    return asdict(preview)


class ListedByHandIn(BaseModel):
    link: str = Field(max_length=500)
    price_cents: int


@router.post("/cards/{card_id}/listed-by-hand")
def listed_by_hand(card_id: int, body: ListedByHandIn, session: DbSession, user: CurrentUser) -> CardOut:
    """For a card listed on eBay's own site without CARDLOT (#228), as when eBay isn't connected: the finished
    listing's link marks it Listed, with its price, date and item number."""
    card = ebay_listing.listed_by_hand(session, user, _card(session, card_id), body.link, body.price_cents)
    session.commit()
    return CardOut.of(card)


class SeasonIO(BaseModel):
    sport: str = Field(max_length=40)
    start_month: int
    start_day: int
    end_month: int
    end_day: int


class SatCardOut(BaseModel):
    id: int
    serial: str
    description: str
    status: str
    price_cents: int | None
    owned: str
    suggestion: str


class SatTooLongOut(BaseModel):
    purchase_date: date
    lot: str
    card_ids: list[int]
    cards: int
    cheap: bool
    words: str = ""  # "31 of the 50 cards from TEST show (August 2025) haven't sold"
    rows: list[SatCardOut] = []


@router.get("/seasons")
def list_seasons(session: DbSession, _user: CurrentUser) -> list[SeasonIO]:
    """Each sport's usual season, for "sat too long" (#264). Sports not listed have no season."""
    found = sat_too_long.seasons(session)
    return [SeasonIO(sport=sport, **vars(season)) for sport, season in sorted(found.items())]


@router.put("/seasons")
def set_season(body: SeasonIO, session: DbSession, user: CurrentUser) -> list[SeasonIO]:
    start, end = (body.start_month, body.start_day), (body.end_month, body.end_day)
    sat_too_long.set_season(session, user, body.sport.strip(), start, end)
    session.commit()
    return list_seasons(session, user)


@router.get("/sat-too-long")
def cards_sat_too_long(session: DbSession, user: CurrentUser) -> list[SatTooLongOut]:
    """Purchases with cards that have sat unsold too long (#264), one per purchase, each with its cards and a
    suggestion for each. Uses the days and the cheap line as set on Sabo's watches. Sabo only points them out."""
    today = business.today(session)
    days = sabo_watches.number_of(session, "sat_too_long")
    dollars = sabo_watches.number_of(session, "sat_too_long_cheap")
    found = sat_too_long.with_their_cards(
        session, today, no_season_days=days, cheap_cents=dollars * 100, by_cost=may(user, Permission.SEE_COST)
    )
    totals = sabo_watches.bought_together(session)
    return [
        SatTooLongOut(
            **vars(each),
            words=sabo_watches.purchase_words(each, totals),
            rows=[SatCardOut(**vars(row)) for row in rows],
        )
        for each, rows in found
    ]


@router.get("/listed-prices")
def listed_cards_to_look_at(session: DbSession, _user: CurrentUser) -> listed_prices.ListedPrices:
    """Listed cards that look priced too low or too high, and those with no sale of ours to compare with (#265)."""
    return listed_prices.listed_prices(session, business.today(session))


class StillLiveOut(BaseModel):
    id: int
    card_id: int
    serial: str
    description: str
    how: str
    left_at: datetime
    ebay_item_id: str
    link: str
    say: str
    can_end: bool
    end_problem: str
    take_out: bool
    lower_to: int


@router.get("/still-live")
def list_still_live(request: Request, session: DbSession, _user: CurrentUser) -> list[StillLiveOut]:
    """Cards that left us while Listed, whose eBay listing may still be for sale (#231, step 1). ``can_end``: the
    "End the listing" button is offered (step 2)."""
    ebay = request.app.state.ebay
    connected = ebay is not None and ebay_account.connection(session, ebay) is not None
    return [StillLiveOut(**vars(row)) for row in still_live.still_live(session, connected)]


@router.post("/cards/{card_id}/end-listing")
def end_listing_of_card(card_id: int, request: Request, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    """A person takes a card that is still here off eBay. It goes back on Hold once eBay says the listing is over."""
    ebay_ending.end_for_card(session, request.app.state.ebay, user, _card(session, card_id))
    session.commit()
    return {"ended": True}


@router.post("/still-live/{row_id}/end")
def end_still_live(row_id: int, request: Request, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    """A person clicked "End the listing": CARDLOT ends it on eBay, checks that it ended, and takes it off the list.
    When eBay can't be reached or refuses, the answer says so and it stays on the list."""
    ebay_ending.end_listing(session, request.app.state.ebay, user, row_id)
    session.commit()
    return {"ended": True}


class DoubleSaleOut(BaseModel):
    id: int
    serial: str
    description: str
    where_sold: str
    sold_at: datetime | None
    sold_by: str
    order_id: str
    order_cents: int
    ordered_at: datetime | None
    other_cards: int
    cancelled_at: datetime | None
    refund_failed: bool
    cancel_problem: str
    can_tick_refund: bool


class DoubleSalesOut(BaseModel):
    open: list[DoubleSaleOut]
    cancels_last_year: int
    can_cancel: bool  # the button cancels on eBay; otherwise a person does it on eBay's page


@router.get("/double-sales")
def list_double_sales(request: Request, session: DbSession, _user: CurrentUser) -> DoubleSalesOut:
    """Cards sold on eBay and another way that nobody has settled (#231, step 4). Every screen asks for this every few
    seconds; it never asks eBay."""
    return DoubleSalesOut(
        open=[DoubleSaleOut(**vars(row)) for row in double_sales.open_ones(session)],
        cancels_last_year=double_sales.cancels_last_year(session),
        can_cancel=double_sales.can_cancel(session, request.app.state.ebay),
    )


@router.post("/double-sales/{row_id}/cancel")
def cancel_double_sale(row_id: int, request: Request, session: DbSession, user: CurrentUser) -> DoubleSalesOut:
    """A person confirmed "Cancel and refund the eBay order". It can't be taken back. When eBay refuses, the answer has
    the reason in ``cancel_problem``."""
    double_sales.cancel_on_ebay(session, request.app.state.ebay, user, row_id)
    session.commit()
    return list_double_sales(request, session, user)


@router.post("/double-sales/{row_id}/cancelled")
def double_sale_cancelled(row_id: int, request: Request, session: DbSession, user: CurrentUser) -> DoubleSalesOut:
    """A person cancelled the order on eBay's page. CARDLOT checks that with eBay when it can."""
    double_sales.say_cancelled(session, request.app.state.ebay, user, row_id)
    session.commit()
    return list_double_sales(request, session, user)


@router.post("/double-sales/{row_id}/refunded")
def double_sale_refunded(row_id: int, request: Request, session: DbSession, user: CurrentUser) -> DoubleSalesOut:
    """A person saw on eBay that the buyer is refunded."""
    double_sales.say_refunded(session, user, row_id)
    session.commit()
    return list_double_sales(request, session, user)


@router.post("/double-sales/{row_id}/keep")
def double_sale_keep(row_id: int, request: Request, session: DbSession, user: CurrentUser) -> DoubleSalesOut:
    """We still have the card and undid the other sale: the eBay order takes it."""
    double_sales.keep_ebay_order(session, user, row_id)
    session.commit()
    return list_double_sales(request, session, user)


class LiveCardOut(BaseModel):
    """A card eBay may be selling now. ``link`` is its listing, or our active listings without an item number."""

    card_id: int
    serial: str
    description: str
    link: str
    say: str


@router.get("/listed-now")
def listed_now(card_id: Annotated[list[int], Query()], session: DbSession, _user: CurrentUser) -> list[LiveCardOut]:
    """Which of these cards are live on eBay, to warn before they are sold, traded or sent off (#231, step 1)."""
    return [LiveCardOut(**vars(card)) for card in still_live.listed_among(session, card_id)]


class EbayProblemOut(BaseModel):
    kind: str
    since: datetime
    title: str
    body: str


class EbayHealthOut(BaseModel):
    """``last_checked_at`` is the last time eBay answered. ``at_risk`` is only filled while something is wrong."""

    connected: bool
    last_checked_at: datetime | None
    payouts_checked_at: datetime | None  # when eBay last answered about payouts (#229)
    problem: EbayProblemOut | None
    sign_in_helps: bool  # connecting eBay again is the fix
    comes_back: bool  # as in EbayStatusOut
    at_risk: list[LiveCardOut]


@router.get("/ebay-health")
def get_ebay_health(request: Request, session: DbSession, _user: CurrentUser) -> EbayHealthOut:
    """Whether CARDLOT can still work with eBay, as saved at the last check: this never asks eBay (#231, step 5)."""
    ebay = request.app.state.ebay
    problem = ebay_health.problem_now(session)
    return EbayHealthOut(
        connected=ebay is not None and ebay_account.connection(session, ebay) is not None,
        last_checked_at=ebay_health.last_looked(session),
        payouts_checked_at=ebay_health.payouts_last_came(session),
        problem=EbayProblemOut(kind=problem.kind, since=problem.since, title=problem.title, body=problem.body)
        if problem
        else None,
        sign_in_helps=problem is not None and problem.kind in ebay_health.NEEDS_JESSE,
        comes_back=is_online(request),
        at_risk=[LiveCardOut(**vars(still_live.live_card(card))) for card in ebay_health.cards_at_risk(session)]
        if problem and problem.kind not in (ebay_health.LISTING, *ebay_health.LISTINGS_ARE_FINE)
        else [],
    )


class ListAgainOut(BaseModel):
    id: int
    serial: str
    description: str
    price_cents: int | None


@router.get("/list-again")
def cards_to_list_again(session: DbSession, _user: CurrentUser) -> list[ListAgainOut]:
    """Cards whose listing was ended because they left, and that came back unsold (#231, step 2)."""
    return [
        ListAgainOut(
            id=row.id,
            serial=row.card.serial,
            description=row.card.description,
            price_cents=row.card.listed_price_cents,
        )
        for row in still_live.to_list_again(session)
    ]


@router.post("/list-again/{row_id}")
def list_card_again(row_id: int, request: Request, session: DbSession, user: CurrentUser) -> dict:
    """A person clicked "List it again": its ended listing goes live on eBay as it was."""
    return asdict(ebay_listing.list_again(session, request.app.state.ebay, user, row_id))


@router.post("/list-again/{row_id}/no")
def keep_card_off_ebay(row_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    still_live.keep_off_ebay(session, user, row_id)
    session.commit()
    return {"listed": False}


class SoldOnEbayIn(BaseModel):
    order_number: str = Field(max_length=40)


@router.post("/cards/{card_id}/sold-on-ebay")
def sold_on_ebay(card_id: int, body: SoldOnEbayIn, request: Request, session: DbSession, user: CurrentUser) -> CardOut:
    """A person saw that eBay sold this card (#231, step 5). It works without eBay connected."""
    card = _card(session, card_id)
    ebay_orders.sold_by_hand(session, request.app.state.ebay, user, card, body.order_number)
    session.commit()
    return CardOut.of(card)


@router.post("/cards/{card_id}/ebay-order-cancelled")
def ebay_order_cancelled(card_id: int, session: DbSession, user: CurrentUser) -> CardOut:
    """The eBay order this card waits for was cancelled, or its number was wrong: the card is free again."""
    card = _card(session, card_id)
    ebay_orders.free_by_hand(session, user, card)
    session.commit()
    return CardOut.of(card)


class AutoEndOut(BaseModel):
    """Jesse's switch "End a listing by itself when its card is sold somewhere else" (#231, step 2)."""

    on: bool
    changed_at: datetime | None
    changed_by: str
    can_change: bool  # only the approver may


class AutoEndIn(BaseModel):
    on: bool


def _auto_end_out(setting: ebay_ending.AutoEndSetting, user: User) -> AutoEndOut:
    return AutoEndOut(**vars(setting), can_change=may(user, Permission.BUSINESS))


@router.get("/ebay-auto-end")
def get_auto_end(session: DbSession, user: CurrentUser) -> AutoEndOut:
    return _auto_end_out(ebay_ending.auto_end_setting(session), user)


@router.put("/ebay-auto-end")
def put_auto_end(body: AutoEndIn, session: DbSession, user: CurrentUser) -> AutoEndOut:
    setting = ebay_ending.set_auto_end(session, user, body.on)
    session.commit()
    return _auto_end_out(setting, user)


@router.post("/still-live/{row_id}/ended")
def tick_still_live(row_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    """A person ended the listing on eBay: it comes off the list."""
    still_live.mark_ended(session, user, row_id)
    session.commit()
    return {"ended": True}


class ShippingCardOut(BaseModel):
    serial: str  # empty for low-value cards sold by count
    description: str


class ShipmentOut(BaseModel):
    """One sale, however many cards: ``kind`` ("sale" or "whatnot") and ``id`` name it when it's marked."""

    kind: shipping.Kind
    id: int
    cards: list[ShippingCardOut]
    channel: str
    sold_date: date
    days_waiting: int
    note: str
    shipped_at: datetime | None
    shipped_by: str


class ShippingOut(BaseModel):
    since: date | None  # sales from before this day are left out
    to_ship: list[ShipmentOut]
    shipped: list[ShipmentOut]


@router.get("/shipping")
def list_shipping(session: DbSession, _user: CurrentUser) -> ShippingOut:
    """Sold cards that still have to ship, oldest first, and what was marked shipped in the last week (#153)."""
    return ShippingOut.model_validate(shipping.watch(session, business.today(session)), from_attributes=True)


@router.post("/shipping/{kind}/{row_id}/shipped")
def mark_shipped(kind: shipping.Kind, row_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    shipping.mark_shipped(session, user, kind, row_id, business.today(session))
    session.commit()
    return {"shipped": True}


@router.delete("/shipping/{kind}/{row_id}/shipped")
def undo_shipped(kind: shipping.Kind, row_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    shipping.undo_shipped(session, user, kind, row_id, business.today(session))
    session.commit()
    return {"shipped": False}


def _ebay(request: Request) -> EbayClient:
    ebay = request.app.state.ebay
    if ebay is None:
        raise BookkeepingError("eBay is not set up yet: whoever runs this CARDLOT has to get it ready first.")
    return ebay


def _card(session: DbSession, card_id: int) -> Card:
    card = session.get(Card, card_id)
    if card is None:
        raise NotFound("This card isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return card
