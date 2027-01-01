"""Auctions, offers and a later start on eBay (#477), with a stand-in for eBay. Made-up data only."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import sign_in
from sqlalchemy import select
from test_sabo import FakeEbay, add_card, add_photo, app_client, connect, list_it

from cardlot.db import session_scope
from cardlot.ebay import CONNECTION_FAILED, EbayError
from cardlot.models import Card, CardStatus, EbayListing, Notification, StillLiveOnEbay
from cardlot.services import ebay_auctions, ebay_ending
from cardlot.services.listed_prices import listed_prices

AUCTION = {"sell_as": "auction", "days": 7}
ITEM = "110000000001"


class AuctionEbay(FakeEbay):
    """One offer at a time, as FakeEbay. ``bids``: whether the auction has any, None when eBay doesn't say, or an error
    to raise."""

    def __init__(self):
        super().__init__()
        self.bids, self.withdrawn = False, []

    def offer(self, _token, _offer_id):
        return dict(self.offers[0])

    def has_bids(self, item_id):
        assert item_id == ITEM
        return self._answer(self.bids)

    def withdraw_offer(self, _token, offer_id):
        self.withdrawn.append(offer_id)
        self.over()

    def over(self, sold=0):
        listing = {"listingId": ITEM, "listingStatus": "ENDED", "soldQuantity": sold}
        self.offers[0].update(status="UNPUBLISHED", listing=listing)


@pytest.fixture
def ebay():
    return AuctionEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    client.headers = sign_in(client, "test-approver")
    connect(client)
    return client


def ready_card(client, **fields):
    card_id = add_card(client, **fields)
    add_photo(client, card_id)
    return card_id


def put_up(client, card_id, price_cents=999, **terms):
    done = list_it(client, card_id, price_cents, **terms)
    assert done.status_code == 201, done.text
    return done.json()


def card_of(client, card_id):
    return client.get(f"/api/inventory/cards/{card_id}").json()


def take_off(client, card_id):
    body = {"card_ids": [card_id], "changes": {"status": "hold"}}
    assert client.patch("/api/inventory/cards/bulk", json=body).status_code == 200


def time_is_over(client):
    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(EbayListing)).one().ends_at = datetime.now(UTC) - timedelta(hours=1)


def look(client, ebay):
    with session_scope(client.app.state.session_factory) as session:
        ebay_auctions.look_at_ended(session, ebay)
        session.flush()
        return [notice.title for notice in session.scalars(select(Notification))]


def test_an_auction_goes_up_with_its_prices_and_says_when_it_ends(client, ebay):
    card_id = ready_card(client)
    done = put_up(client, card_id, 999, **AUCTION, reserve_cents=2000, buy_now_cents=5000)
    [offer] = ebay.offers
    assert (offer["format"], offer["listingDuration"], offer["availableQuantity"]) == ("AUCTION", "DAYS_7", 1)
    assert {name: each["value"] for name, each in offer["pricingSummary"].items()} == {
        "auctionStartPrice": "9.99",
        "auctionReservePrice": "20.00",
        "price": "50.00",
    }
    assert "bestOfferTerms" not in offer["listingPolicies"]
    assert done["how"].startswith("Auction, ends ")
    assert card_of(client, card_id)["ebay_how"] == done["how"]
    [row] = [row for row in client.get("/api/inventory/cards").json() if row["id"] == card_id]
    assert (row["ebay_how"], row["listed_price_cents"]) == (done["how"], 999)


def test_offers_get_a_lowest_one_and_a_plain_listing_stays_as_it_was(client, ebay):
    put_up(client, ready_card(client), 5000, takes_offers=True, lowest_offer_cents=4000)
    policies = ebay.offers[0]["listingPolicies"]
    assert policies["bestOfferTerms"] == {
        "bestOfferEnabled": True,
        "autoDeclinePrice": {"currency": "USD", "value": "40.00"},
    }
    ebay.offers.clear()
    plain = ready_card(client)
    put_up(client, plain, 5000)
    [offer] = ebay.offers
    assert (offer["format"], offer["listingDuration"]) == ("FIXED_PRICE", "GTC")
    assert "bestOfferTerms" not in offer["listingPolicies"] and "listingStartDate" not in offer


@pytest.mark.parametrize(
    ("terms", "why"),
    [
        ({"sell_as": "auction", "days": 4}, "1, 3, 5, 7 or 10 days"),
        ({**AUCTION, "reserve_cents": 999}, "more than the starting price"),
        ({**AUCTION, "buy_now_cents": 1298}, "30% above"),
        ({**AUCTION, "buy_now_cents": 1500, "reserve_cents": 2000}, "less than the reserve"),
        ({**AUCTION, "takes_offers": True}, "not with an auction"),
        ({"takes_offers": True, "lowest_offer_cents": 999}, "less than the price"),
        ({"lowest_offer_cents": 500}, "Turn on offers"),
        ({"starts_at": "2020-01-01T00:00:00Z"}, "at least 5 minutes"),
        ({"starts_at": "2090-01-01T00:00:00Z"}, "up to 3 weeks"),
    ],
)
def test_what_ebay_would_refuse_is_refused_before_anything_is_sent(client, ebay, terms, why):
    refused = list_it(client, ready_card(client), 999, **terms)
    assert refused.status_code == 400 and why in refused.json()["detail"]
    assert (ebay.offers, ebay.items) == ([], {})


def test_a_later_start_counts_as_listed_and_can_be_ended_before_it_begins(client, ebay):
    card_id = ready_card(client)
    starts = datetime.now(UTC) + timedelta(days=2)
    done = put_up(client, card_id, **AUCTION, starts_at=starts.isoformat())
    assert ebay.offers[0]["listingStartDate"] == starts.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    assert done["how"].startswith("Auction, starts ")
    ebay.offers[0]["listing"]["listingStatus"] = "INACTIVE"
    ebay.bids = EbayError(CONNECTION_FAILED, "eBay doesn't show it yet, so it must not be asked")
    take_off(client, card_id)
    [row] = client.get("/api/sabo/still-live").json()
    assert client.post(f"/api/sabo/still-live/{row['id']}/end").status_code == 200
    assert ebay.withdrawn == ["TEST-offer"]


@pytest.mark.parametrize(
    ("bids", "says"),
    [(True, "has bids"), (None, "didn't say"), (EbayError(CONNECTION_FAILED, "TEST down"), "didn't say")],
)
def test_an_auction_with_bids_is_never_ended_by_the_switch_or_a_click(client, ebay, bids, says):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    ebay.bids = bids
    assert client.put("/api/sabo/ebay-auto-end", json={"on": True}).status_code == 200
    take_off(client, card_id)  # the switch tries to end it
    [row] = client.get("/api/sabo/still-live").json()
    assert says in row["end_problem"]
    refused = client.post(f"/api/sabo/still-live/{row['id']}/end")
    assert refused.status_code == 400 and says in refused.json()["detail"]
    with client.app.state.session_factory() as session:
        assert session.scalars(select(Notification).where(Notification.kind == "ebay_listing_not_ended")).first()
    assert ebay.withdrawn == []


def test_an_auction_without_bids_is_ended(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    client.put("/api/sabo/ebay-auto-end", json={"on": True})
    take_off(client, card_id)
    assert ebay.withdrawn == ["TEST-offer"]
    assert client.get("/api/sabo/still-live").json() == []


def test_a_new_asking_price_never_changes_a_running_auction(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    before = dict(ebay.offers[0])
    answer = client.put(f"/api/inventory/cards/{card_id}", json={"listed_price_cents": 5000}).json()
    assert answer["ebay_price_problems"] == ["CL-000001 is in an auction on eBay. The new price is only in CARDLOT."]
    assert ebay.offers == [before]


def test_a_price_below_the_lowest_offer_takes_that_limit_off(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, 5000, takes_offers=True, lowest_offer_cents=4000)
    client.put(f"/api/inventory/cards/{card_id}", json={"listed_price_cents": 4500})
    assert ebay.offers[0]["listingPolicies"]["bestOfferTerms"]["autoDeclinePrice"]["value"] == "40.00"
    answer = client.put(f"/api/inventory/cards/{card_id}", json={"listed_price_cents": 4000}).json()
    assert answer["ebay_price_problems"] == []
    assert ebay.offers[0]["pricingSummary"]["price"]["value"] == "40.00"
    assert ebay.offers[0]["listingPolicies"]["bestOfferTerms"] == {"bestOfferEnabled": True}


def test_an_auction_nobody_won_puts_the_card_back_on_hold_once(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    assert look(client, ebay) == []  # still running
    time_is_over(client)
    assert look(client, ebay) == []  # eBay hasn't closed it yet
    ebay.over()
    assert look(client, ebay) == ["Nobody won the auction of CL-000001"]
    card = card_of(client, card_id)
    assert (card["status"], card["ebay_item_id"], card["ebay_how"]) == ("hold", "", "")
    assert len(look(client, ebay)) == 1
    with client.app.state.session_factory() as session:
        assert session.scalars(select(StillLiveOnEbay)).all() == []


def test_an_auction_that_ebay_keeps_up_at_a_fixed_price_says_so(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    time_is_over(client)
    ebay.offers[0].update(format="FIXED_PRICE", pricingSummary={"price": {"currency": "USD", "value": "12.00"}})
    assert look(client, ebay) == ["Nobody won the auction of CL-000001"]
    card = card_of(client, card_id)
    assert (card["status"], card["listed_price_cents"], card["ebay_how"]) == ("listed", 1200, "Fixed price")


def test_an_auction_that_ebay_keeps_up_without_a_price_or_a_new_format_is_understood(client, ebay):
    """eBay's createOffer: unsold, "the listing duration will be GTC". It doesn't say what becomes of the rest."""
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    time_is_over(client)
    ebay.offers[0].update(listingDuration="GTC")
    assert look(client, ebay) == ["Nobody won the auction of CL-000001"]
    card = card_of(client, card_id)
    assert (card["status"], card["listed_price_cents"], card["ebay_how"]) == ("listed", 999, "Fixed price")


def test_one_auction_that_ebay_refuses_to_say_anything_about_holds_up_nothing(client, ebay, monkeypatch):
    gone, other = ready_card(client), ready_card(client)
    with session_scope(client.app.state.session_factory) as session:
        for card_id, item in ((gone, "TEST-1"), (other, "TEST-2")):
            card = session.get(Card, card_id)
            card.status, card.ebay_item_id, card.ebay_offer_id = CardStatus.LISTED, item, item
            over = datetime.now(UTC) - timedelta(hours=1)
            session.add(EbayListing(ebay_item_id=item, is_auction=True, ends_at=over))

    def offer(_token, offer_id):
        if offer_id == "TEST-1":
            raise EbayError("25713", "This Offer is not available.", 404)
        return {"status": "UNPUBLISHED", "format": "AUCTION"}

    monkeypatch.setattr(ebay, "offer", offer)
    assert look(client, ebay) == ["Nobody won the auction of CL-000002"]
    assert card_of(client, gone)["status"] == "listed"


@pytest.mark.parametrize(("days", "stays"), [(2, True), (-2, False)])
def test_listed_again_it_keeps_a_start_that_is_still_to_come(client, ebay, days, stays):
    card_id = ready_card(client)
    put_up(client, card_id, 5000, starts_at=(datetime.now(UTC) + timedelta(days=2)).isoformat())
    start = (datetime.now(UTC) + timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    ebay.over()
    ebay.offers[0]["listingStartDate"] = start
    sent = []
    ebay.update_offer = lambda _token, _offer_id, offer: sent.append(offer)
    with session_scope(client.app.state.session_factory) as session:
        card = session.get(Card, card_id)
        row = StillLiveOnEbay(
            card_id=card_id, ebay_item_id=ITEM, ebay_offer_id="TEST-offer", how="whatnot", ended_at=datetime.now(UTC)
        )
        session.add(row)
        card.status, card.ebay_item_id, card.ebay_offer_id = CardStatus.HOLD, "", ""
        session.flush()
        row_id = row.id
    assert client.post(f"/api/sabo/list-again/{row_id}").status_code == 200
    assert (sent == []) is stays
    assert card_of(client, card_id)["ebay_how"].startswith("Fixed price, starts") is stays


def test_a_sold_auction_stays_listed_until_its_order_comes(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    time_is_over(client)
    ebay.over(sold=1)
    assert look(client, ebay) == []
    assert card_of(client, card_id)["status"] == "listed"


def test_an_auction_is_not_compared_with_our_own_sales(client, ebay):
    put_up(client, ready_card(client), **AUCTION)
    with client.app.state.session_factory() as session:
        found = listed_prices(session, datetime.now(UTC).date())
        assert (found.too_low, found.too_high, found.nothing_to_compare_count) == ([], [], 0)


def test_the_usual_way_is_kept_only_when_asked(client, ebay):
    usual = {"sell_as": "fixed_price", "takes_offers": False, "days": 7}
    card_id = ready_card(client)
    preview = f"/api/sabo/cards/{card_id}/listing-preview"
    put_up(client, ready_card(client), **AUCTION)
    assert client.get(preview).json()["usual_way"] == usual
    ebay.offers.clear()
    put_up(client, ready_card(client), sell_as="auction", days=5, is_usual=True)
    assert client.get(preview).json()["usual_way"] == {"sell_as": "auction", "takes_offers": False, "days": 5}


def test_an_offer_is_live_until_ebay_says_it_is_over():
    offer = {"status": "PUBLISHED", "listing": {"listingId": ITEM}}
    for status, is_live in (("ACTIVE", True), ("INACTIVE", True), ("ENDED", False), ("OUT_OF_STOCK", False)):
        offer["listing"]["listingStatus"] = status
        assert ebay_ending.is_live_offer(offer) is is_live
    assert not ebay_ending.is_live_offer({"status": "UNPUBLISHED", "listing": {"listingId": ITEM}})


def test_a_card_that_left_is_not_put_back_by_its_auction(client, ebay):
    card_id = ready_card(client)
    put_up(client, card_id, **AUCTION)
    time_is_over(client)
    with session_scope(client.app.state.session_factory) as session:
        session.get(Card, card_id).status = CardStatus.SOLD
    ebay.over()
    assert look(client, ebay) == []
