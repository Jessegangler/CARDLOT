"""Sabo's selling assistant against a stand-in for eBay: price checks, the 35% rule, connecting and listing."""

from datetime import date, timedelta

import pytest
from conftest import TEST_PASSWORD, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import select

from cardlot.api import create_app
from cardlot.config import load_settings
from cardlot.db import session_scope
from cardlot.ebay import (
    BASIC_SIGN_IN_SCOPES,
    CONNECTION_FAILED,
    SCOPE_CANCEL,
    SCOPE_CLAIMS,
    SCOPE_LISTINGS,
    SCOPE_MESSAGES,
    SCOPE_ORDERS,
    SCOPE_ORDERS_CHANGE,
    SCOPE_PAYOUTS,
    SELLER_SCOPES,
    SIGN_IN_SCOPES,
    SIGN_IN_WITHOUT_CANCELLING,
    SIGN_IN_WITHOUT_CLAIMS,
    EbayError,
)
from cardlot.models import (
    AuditLog,
    Card,
    CardStatus,
    Channel,
    EbayConnection,
    EbaySignIn,
    RestoreNote,
    Role,
    StillLiveOnEbay,
    User,
)
from cardlot.services.auth import create_user
from cardlot.services.ebay_listing import listing_title
from cardlot.services.price_check import suggested_price
from cardlot.services.whatnot import PickedCard, create_show

TITLE = "2025 Topps Chrome - Sam Testman #139 Refractor (RC)"
JPEG = b"\xff\xd8\xffTEST"
SETTINGS = {"payment_policy_id": "TEST-pay", "return_policy_id": "TEST-return", "shipping_policy_id": "TEST-ship"}


def sold(value, day, title=TITLE):
    return {
        "title": title,
        "lastSoldPrice": {"value": value, "currency": "USD"},
        "lastSoldDate": f"{day}T10:00:00Z",
        "itemWebUrl": "https://ebay.test/sold",
    }


def listed(value, title=TITLE, **more):
    return {"title": title, "price": {"value": value, "currency": "USD"}, "itemWebUrl": "https://ebay.test/now", **more}


class FakeEbay:
    """Answers like EbayClient. ``sold`` and ``listed`` are the search results, or an error to raise."""

    client_secret = "TEST-secret"

    def __init__(self, environment="production"):
        self.environment = environment
        self.sold, self.listed = [], []
        self.saved_locations, self.offers = [], []
        self.items, self.published = {}, []
        self.publish_error = None
        self.required, self.required_asked = [], 0  # eBay's required item specifics, or an error to raise

    def recently_sold(self, _words):
        return self._answer(self.sold)

    def listed_now(self, _words):
        return self._answer(self.listed)

    def required_details(self, category_id="261328"):
        self.required_asked += 1
        if isinstance(self.required, dict):  # by category
            return self.required.get(category_id, [])
        return self._answer(self.required)

    @staticmethod
    def _answer(found):
        if isinstance(found, EbayError):
            raise found
        return found

    def sign_in_url(self, state, scopes=()):
        self.scopes_asked = list(scopes)
        return f"https://ebay.test/authorize?state={state}"

    def exchange_code(self, code):
        assert code == "TEST code"
        return "TEST-refresh"

    def signed_in_user(self, _token):
        return "TEST-user"

    def seller_token(self, refresh_token, _scopes=()):
        assert refresh_token == "TEST-refresh"
        return "TEST-token"

    def policies(self, _token, kind):
        return [{f"{kind}PolicyId": f"TEST-{kind}", "name": f"TEST {kind}"}]

    def locations(self, _token):
        return self.saved_locations

    def create_location(self, _token, key, postal_code):
        self.saved_locations.append({"merchantLocationKey": key, "zip": postal_code})

    def upload_image(self, _token, data, _content_type):
        return f"https://i.test/{data[-1:].decode()}"

    def save_item(self, _token, sku, item):
        self.items[sku] = item

    def offers_for(self, _token, sku):
        return [offer for offer in self.offers if offer["sku"] == sku]

    def create_offer(self, _token, offer):
        self.offers.append({**offer, "offerId": "TEST-offer", "status": "UNPUBLISHED"})
        return "TEST-offer"

    def update_offer(self, _token, _offer_id, offer):
        self.offers[0].update(offer)

    def publish_offer(self, _token, offer_id):
        if self.publish_error:
            raise self.publish_error
        self.published.append(offer_id)
        self.offers[0].update(status="PUBLISHED", listing={"listingId": "110000000001", "listingStatus": "ACTIVE"})
        return "110000000001"

    def listing_url(self, listing_id):
        return f"https://ebay.test/itm/{listing_id}"


def app_client(tmp_path, ebay):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", ebay=ebay)
    with session_scope(app.state.session_factory) as session:
        for name, role in (("approver", Role.APPROVER), ("partner", Role.PARTNER), ("accountant", Role.ACCOUNTANT)):
            create_user(session, f"test-{name}", TEST_PASSWORD, role)
    return TestClient(app)


@pytest.fixture
def ebay():
    return FakeEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    client.headers = sign_in(client, "test-approver")
    return client


def add_card(client, title=TITLE, cost_cents=500, **fields):
    with session_scope(client.app.state.session_factory) as session:
        number = session.query(Card).count() + 1
        card = Card(serial=f"CL-{number:06d}", description=title, cost_cents=cost_cents, **fields)
        session.add(card)
        session.flush()
        return card.id


def check(client, *card_ids):
    response = client.post("/api/sabo/price-checks", json={"card_ids": list(card_ids)})
    assert response.status_code == 200, response.text
    return response.json()


def connect(client):
    state = client.post("/api/sabo/ebay/sign-in").json()["url"].split("state=")[1]
    address = f"https://ebay.test/done?isAuthSuccessful=true&state={state}&code=TEST%20code&expires_in=299"
    assert client.post("/api/sabo/ebay/finish", json={"address": address}).status_code == 200
    ready = client.put("/api/sabo/ebay/listing-settings", json={**SETTINGS, "zip_code": "00000"})
    expected = {"environment": client.app.state.ebay.environment, "connected": True, "ready_to_list": True}
    assert ready.json() == expected | {"comes_back": False}


def add_photo(client, card_id, side="front", data=JPEG):
    return client.put(f"/api/sabo/cards/{card_id}/photos/{side}", files={"file": ("a.jpg", data)})


def list_it(client, card_id, price_cents=1999, **more):
    return client.post("/api/sabo/listings", json={"card_id": card_id, "price_cents": price_cents, **more})


# Price checks: only our own sales away from eBay (#265)


def our_sale(client, channel=Channel.WHATNOT, price_cents=4000, days_ago=10, title=TITLE):
    """A card like the one being checked, that we sold ourselves."""
    return add_card(
        client,
        title,
        status=CardStatus.SOLD,
        sold_channel=channel,
        sheet_sold_date=date.today() - timedelta(days=days_ago),
        sheet_sold_price_cents=price_cents,
    )


def test_the_newest_of_our_own_sales_away_from_ebay_sets_the_price(client, ebay):
    ebay.sold = EbayError(CONNECTION_FAILED, "eBay must not be asked")
    ebay.listed = EbayError(CONNECTION_FAILED, "eBay must not be asked")
    our_sale(client, Channel.WHATNOT, 9000, days_ago=40)
    our_sale(client, Channel.IN_PERSON, 4000, days_ago=5)
    found = check(client, add_card(client, cost_cents=1000))
    assert (found["sold_state"], found["listed_state"], found["error"]) == ("not_used", "not_used", "")
    [result] = found["checks"]
    assert (result["basis"], result["market_cents"], result["suggested_price_cents"]) == ("own_sale", 4000, 3999)
    assert result["own_sale"]["where"] == "in person or at a card show"
    assert result["reason"].startswith("Suggested $39.99. We sold this card for $40.00 in person")
    assert result["sell"] and result["sold"] is None and result["listed"] is None


def test_ebay_sales_and_prices_typed_from_ebay_are_never_used(client):
    our_sale(client, Channel.EBAY, 4000)
    card_id = add_card(client, cost_cents=1000, seen_sold_price_cents=5000)
    [result] = check(client, card_id)["checks"]
    assert (result["basis"], result["market_cents"], result["suggested_price_cents"]) == ("none", None, None)
    assert result["reason"] == "I have no sale to go by. What do you want to ask for it?"
    assert result["seen_sold_price_cents"] == 5000  # still shown, never used
    assert "LH_Sold=1" in result["sold_search_url"] and "LH_Sold" not in result["listed_search_url"]


def test_a_sale_older_than_180_days_or_of_another_grade_does_not_count(client):
    our_sale(client, days_ago=200)
    our_sale(client, title=f"PSA 10 {TITLE}")
    [result] = check(client, add_card(client))["checks"]
    assert result["basis"] == "none"


@pytest.mark.parametrize(("cost_cents", "sell"), [(1300, True), (1301, False), (3000, False)])
def test_sell_only_when_we_paid_35_percent_less(client, cost_cents, sell):
    our_sale(client, price_cents=2000)
    [result] = check(client, add_card(client, cost_cents=cost_cents))["checks"]
    assert result["sell"] is sell


def test_it_works_without_ebay(tmp_path):
    client = app_client(tmp_path, None)
    client.headers = sign_in(client, "test-partner")
    card_id = add_card(client)
    assert client.get("/api/sabo/ebay").json() == {
        "environment": "",
        "connected": False,
        "ready_to_list": False,
        "comes_back": False,
    }
    [before] = check(client, card_id)["checks"]
    assert before["basis"] == "none" and not before["sell"]
    our_sale(client, price_cents=1000)
    assert check(client, card_id)["checks"][0]["basis"] == "own_sale"
    assert "not set up" in list_it(client, card_id).json()["detail"]


def test_a_vague_title_is_not_priced(client):
    our_sale(client, title="Sam Testman")
    found = check(client, add_card(client, "Sam Testman"))
    assert found["checks"][0]["title_too_vague"] and found["checks"][0]["basis"] == "none"


def test_the_cost_of_a_group_is_per_card(client):
    our_sale(client, price_cents=100)
    assert check(client, add_card(client, cost_cents=1000, group_count=40))["checks"][0]["paid_percent_less"] == 75


def test_batches_have_a_limit(client):
    assert client.post("/api/sabo/price-checks", json={"card_ids": list(range(51))}).status_code == 422


@pytest.mark.parametrize(("market", "price"), [(2000, 1999), (1999, 1999), (1250, 1199), (99, 99), (40, 99)])
def test_suggested_prices_end_in_99(market, price):
    assert suggested_price(market) == price


# Connecting


def test_only_jesse_connects_and_the_sign_in_must_be_ours(client):
    assert client.post("/api/sabo/ebay/sign-in", headers=sign_in(client, "test-partner")).status_code == 403
    for address in ("https://ebay.test/done", "https://ebay.test/done?code=TEST%20code&state=someone-else"):
        assert client.post("/api/sabo/ebay/finish", json={"address": address}).status_code == 400


def test_the_sign_in_asks_for_every_permission_at_once_and_can_fall_back_to_listing_only(client):
    client.post("/api/sabo/ebay/sign-in")
    assert client.app.state.ebay.scopes_asked == list(SIGN_IN_SCOPES)
    assert {SCOPE_ORDERS, SCOPE_ORDERS_CHANGE, SCOPE_PAYOUTS, SCOPE_MESSAGES} <= set(SIGN_IN_SCOPES)

    client.post("/api/sabo/ebay/sign-in", json={"without_claims": True})
    assert client.app.state.ebay.scopes_asked == list(SIGN_IN_WITHOUT_CLAIMS)
    assert set(SIGN_IN_SCOPES) - set(SIGN_IN_WITHOUT_CLAIMS) == {SCOPE_CLAIMS, SCOPE_LISTINGS}

    client.post("/api/sabo/ebay/sign-in", json={"without_cancelling": True})
    assert client.app.state.ebay.scopes_asked == list(SIGN_IN_WITHOUT_CANCELLING)
    assert set(SIGN_IN_SCOPES) - set(SIGN_IN_WITHOUT_CANCELLING) == {SCOPE_CANCEL, SCOPE_CLAIMS, SCOPE_LISTINGS}

    state = client.post("/api/sabo/ebay/sign-in", json={"basic": True}).json()["url"].split("state=")[1]
    assert client.app.state.ebay.scopes_asked == list(BASIC_SIGN_IN_SCOPES)
    assert set(SELLER_SCOPES) <= set(BASIC_SIGN_IN_SCOPES) and SCOPE_PAYOUTS not in BASIC_SIGN_IN_SCOPES

    refused = client.post(
        "/api/sabo/ebay/finish", json={"address": f"https://ebay.test/?state={state}&error=invalid_scope"}
    )
    assert refused.status_code == 400 and "connect with listing only" in refused.json()["detail"]


def test_a_sign_in_counts_once_and_for_an_hour(client):
    state = client.post("/api/sabo/ebay/sign-in").json()["url"].split("state=")[1]
    address = {"address": f"https://ebay.test/?state={state}&code=TEST%20code"}
    assert client.post("/api/sabo/ebay/finish", json=address).status_code == 200
    again = client.post("/api/sabo/ebay/finish", json=address)
    assert again.status_code == 400 and "another sign-in" in again.json()["detail"]

    state = client.post("/api/sabo/ebay/sign-in").json()["url"].split("state=")[1]
    with session_scope(client.app.state.session_factory) as session:
        session.query(EbaySignIn).one().made_at -= timedelta(hours=2)
    late = client.post("/api/sabo/ebay/finish", json={"address": f"https://ebay.test/?state={state}&code=TEST%20code"})
    assert late.status_code == 400 and "too long" in late.json()["detail"]


def test_the_sign_in_is_stored_encrypted(client):
    connect(client)
    with client.app.state.session_factory() as session:
        assert "TEST-refresh" not in session.query(EbayConnection).one().refresh_token_encrypted
    choices = client.get("/api/sabo/ebay/listing-choices").json()
    assert choices["shipping"] == [{"id": "TEST-fulfillment", "name": "TEST fulfillment"}] and choices["has_location"]


def test_the_first_location_needs_a_zip_code(client):
    state = client.post("/api/sabo/ebay/sign-in").json()["url"].split("state=")[1]
    client.post("/api/sabo/ebay/finish", json={"address": f"https://ebay.test/?state={state}&code=TEST%20code"})
    refused = client.put("/api/sabo/ebay/listing-settings", json={**SETTINGS, "zip_code": "abc"})
    assert refused.status_code == 400 and "ZIP" in refused.json()["detail"]


# Listing


def test_one_click_lists_the_card_from_the_database(client, ebay):
    connect(client)
    card_id = add_card(client, sport="Basketball")
    assert client.get(f"/api/inventory/cards/{card_id}").json()["photos"] == []
    add_photo(client, card_id, "back", JPEG + b"b")
    add_photo(client, card_id, "front", JPEG + b"f")
    assert client.get(f"/api/sabo/cards/{card_id}/photos/front").content == JPEG + b"f"
    assert client.get(f"/api/inventory/cards/{card_id}").json()["photos"] == ["front", "back"]

    done = list_it(client, card_id, 123456, condition="excellent")
    assert done.status_code == 201, done.text
    assert done.json() == {
        "listing_id": "110000000001",
        "url": "https://ebay.test/itm/110000000001",
        "price_cents": 123456,
        "is_test": False,
    }
    item = ebay.items["CL-000001"]
    assert item["condition"] == "USED_VERY_GOOD"
    assert item["conditionDescriptors"] == [{"name": "40001", "values": ["400011"]}]
    assert item["product"]["imageUrls"] == ["https://i.test/f", "https://i.test/b"]
    assert item["product"]["aspects"] == {
        "Sport": ["Basketball"],
        "Player/Athlete": ["Sam Testman"],
        "Year Manufactured": ["2025"],
        "Card Number": ["139"],
        "Features": ["Rookie"],
        "Graded": ["No"],
    }
    assert ebay.offers[0]["pricingSummary"]["price"]["value"] == "1234.56"
    assert ebay.offers[0]["listingPolicies"]["fulfillmentPolicyId"] == "TEST-ship"
    with client.app.state.session_factory() as session:
        card = session.get(Card, card_id)
        assert (card.status, card.ebay_item_id) == (CardStatus.LISTED, "110000000001")
        assert (card.listed_price_cents, card.listed_date) == (123456, date.today())
        assert session.query(AuditLog).filter_by(action="card.list_ebay").count() == 1

    again = list_it(client, card_id)
    assert again.status_code == 400 and "listed" in again.json()["detail"]


def test_the_business_own_text_stands_under_the_title_without_contact_details(client, ebay):
    text_of_listings = "/api/business/ebay-listing-text"
    connect(client)
    card_id = add_card(client, "2023 TEST Optic")
    add_photo(client, card_id)
    for refused in ("Call 555 010 0199", "(555) 010-0199", "TEST@example.com", "See www.example.com", "cards.shop"):
        assert client.put(text_of_listings, json={"text": refused}).status_code == 400, refused
    assert client.get(text_of_listings).json() == {"text": "The photos show the exact card you will receive."}

    own = "Ships in 1 day, for $4.99.\n\n<b>Sleeved</b> & boxed. Over $100? Signed for."
    assert client.put(text_of_listings, json={"text": own}).json() == {"text": own}
    assert list_it(client, card_id).status_code == 201
    assert ebay.items["CL-000001"]["product"]["description"] == (
        "<p>2023 TEST Optic</p><p>Ships in 1 day, for $4.99.</p>"
        "<p>&lt;b&gt;Sleeved&lt;/b&gt; &amp; boxed. Over $100? Signed for.</p>"
    )


def test_a_graded_card_sends_its_grader_and_grade(client, ebay):
    connect(client)
    card_id = add_card(client, "PSA9 2023 TEST Optic - Sam Testman #236 (128000000000)")
    add_photo(client, card_id)
    assert list_it(client, card_id).status_code == 201
    item = ebay.items["CL-000001"]
    assert item["condition"] == "LIKE_NEW" and item["product"]["title"] == "PSA9 2023 TEST Optic - Sam Testman #236"
    assert item["conditionDescriptors"] == [
        {"name": "27501", "values": ["275010"]},
        {"name": "27502", "values": ["275022"]},
    ]


def test_a_refused_listing_leaves_the_card_alone_and_can_be_tried_again(client, ebay):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    ebay.publish_error = EbayError("25002", "eBay refused: Sport is missing. (25002)")
    assert "Sport is missing" in list_it(client, card_id).json()["detail"]
    with client.app.state.session_factory() as session:
        assert session.get(Card, card_id).status == CardStatus.HOLD
    ebay.publish_error = None
    assert list_it(client, card_id, 2999).status_code == 201
    assert len(ebay.offers) == 1 and ebay.offers[0]["pricingSummary"]["price"]["value"] == "29.99"


def test_a_listing_already_live_is_taken_over_not_doubled(client, ebay):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    ebay.offers = [
        {
            "sku": "CL-000001",
            "offerId": "TEST-offer",
            "status": "PUBLISHED",
            "listing": {"listingId": "110000000009", "listingStatus": "ACTIVE"},
            "pricingSummary": {"price": {"value": "15.99", "currency": "USD"}},
        }
    ]
    done = list_it(client, card_id, 1999).json()
    assert (done["listing_id"], done["price_cents"], ebay.published) == ("110000000009", 1599, [])


def test_the_pretend_site_never_changes_the_card(tmp_path):
    client = app_client(tmp_path, FakeEbay("sandbox"))
    client.headers = sign_in(client, "test-approver")
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    assert list_it(client, card_id).json()["is_test"]
    with client.app.state.session_factory() as session:
        assert session.get(Card, card_id).status == CardStatus.HOLD


def test_what_cannot_be_listed(client):
    single, group = add_card(client), add_card(client, group_count=3)
    assert "Finish connecting" in list_it(client, single).json()["detail"]
    connect(client)
    assert "photo of the front" in list_it(client, single).json()["detail"]
    assert "group of 3" in list_it(client, group).json()["detail"]
    assert "lowest price" in list_it(client, single, 50).json()["detail"]
    assert "JPEG" in add_photo(client, single, data=b"not a picture").json()["detail"]
    accountant = sign_in(client, "test-accountant")
    body = {"card_id": single, "price_cents": 1999}
    assert client.post("/api/sabo/listings", json=body, headers=accountant).status_code == 403


def test_long_titles_are_cut_at_a_word():
    title = listing_title("2025 TEST " + "Longword " * 12)
    assert len(title) <= 80 and title.endswith("Longword")


def test_the_keys_come_from_the_environment(monkeypatch):
    for name in ("EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET", "EBAY_REDIRECT_NAME", "EBAY_ENV"):
        monkeypatch.delenv(name, raising=False)
    assert load_settings().ebay is None
    monkeypatch.setenv("EBAY_CLIENT_ID", "TEST-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "TEST-secret")
    assert load_settings().ebay.environment == "sandbox"


def test_listed_cards_priced_too_low_or_too_high_against_our_own_sales(client):
    """#265, part 2: only against what a card is worth from our own sales; Sabo never changes a price."""
    from cardlot.services.sabo_watches import BY_KEY

    our_sale(client, Channel.WHATNOT, 4000, days_ago=5)
    low = add_card(client, status=CardStatus.LISTED, listed_price_cents=3000)  # 25% under
    fair = add_card(client, status=CardStatus.LISTED, listed_price_cents=4200)
    high = add_card(client, status=CardStatus.LISTED, listed_price_cents=5500)  # 37.5% over
    add_card(client, "2025 TEST - Nobody Sold #9", status=CardStatus.LISTED, listed_price_cents=100)  # nothing to go by
    today = date.today()
    with client.app.state.session_factory() as session:
        assert BY_KEY["listed_too_low"].count(session, today, 15) == 1
        assert BY_KEY["listed_too_low"].count(session, today, 30) == 0
        assert BY_KEY["listed_too_high"].count(session, today, 25) == 1
        assert BY_KEY["listed_too_high"].count(session, today, 40) == 0
        prices = {card.id: card.listed_price_cents for card in session.query(Card)}
    assert (prices[low], prices[fair], prices[high]) == (3000, 4200, 5500)  # nothing changed
    shown = client.get("/api/sabo/listed-prices").json()
    [cheap], [dear], [unknown] = shown["too_low"], shown["too_high"], shown["nothing_to_compare"]
    assert (cheap["id"], cheap["price_cents"], cheap["worth_cents"], cheap["sold_where"]) == (
        low,
        3000,
        4000,
        "on Whatnot",
    )
    assert dear["id"] == high and unknown["worth_cents"] is None and "LH_Sold" in unknown["sold_search_url"]


@pytest.mark.parametrize(
    ("title", "wanted"),
    [
        ("2023 TEST Chrome - Rookie Name #7 PSA 10", "psa"),
        (TITLE, "testman"),
        ("2024 TEST - Player Name #5 /99", "player"),
    ],
)
def test_a_cards_page_links_to_ebays_own_search_without_ebay_connected(client, title, wanted):
    card = client.get(f"/api/inventory/cards/{add_card(client, title)}").json()
    assert card["ebay_search_url"].startswith("https://www.ebay.com/sch/") and wanted in card["ebay_search_url"].lower()
    assert "LH_Sold" not in card["ebay_search_url"] and "LH_Sold=1" in card["ebay_sold_search_url"]


def test_the_preview_says_which_missing_details_can_be_typed_and_saving_one_fills_it(client, ebay):
    ebay.required = ["Team", "Sport", "TEST Other"]
    connect(client)
    card_id = add_card(client)
    preview = client.get(f"/api/sabo/cards/{card_id}/listing-preview").json()
    fields = {detail["field"]: detail["says"] for detail in preview["to_fill"]}
    assert "team" in fields and set(fields.values()) <= set(preview["missing"])
    assert any('"TEST Other"' in thing for thing in preview["missing"])  # Card details has no box for it
    client.put(f"/api/inventory/cards/{card_id}", json={"team": "TEST Team"})
    preview = client.get(f"/api/sabo/cards/{card_id}/listing-preview").json()
    assert "team" not in {detail["field"] for detail in preview["to_fill"]}
    assert preview["details"]["Team"] == "TEST Team"


def test_the_usual_shipping_policy_is_named(client):
    connect(client)
    assert client.get("/api/sabo/ebay/listing-choices").json()["usual_shipping_id"] == "TEST-ship"


# A price changed in CARDLOT follows to eBay (#228)


def listed_card(client, **fields):
    connect(client)
    card_id = add_card(client, **fields)
    add_photo(client, card_id)
    assert list_it(client, card_id).status_code == 201
    return card_id


def live_price(ebay):
    return ebay.offers[0]["pricingSummary"]["price"]["value"]


def test_a_new_price_on_a_listed_card_goes_to_ebay_with_the_rest_of_the_offer_kept(client, ebay):
    card_id = listed_card(client)
    before = dict(ebay.offers[0])
    saved = client.put(f"/api/inventory/cards/{card_id}", json={"listed_price_cents": 2500})
    assert saved.status_code == 200, saved.text
    assert saved.json()["ebay_price_problems"] == []
    assert live_price(ebay) == "25.00"
    assert ebay.offers[0]["listingPolicies"] == before["listingPolicies"]


def test_a_bulk_price_change_and_its_undo_both_reach_ebay(client, ebay):
    card_id = listed_card(client)
    body = {"card_ids": [card_id], "changes": {"price_change_percent": 10}}
    done = client.patch("/api/inventory/cards/bulk", json=body).json()
    assert done["ebay_price_problems"] == []
    assert live_price(ebay) == "21.99"
    assert client.post("/api/inventory/cards/bulk/undo", json={"items": done["undo"]}).status_code == 200
    assert live_price(ebay) == "19.99"


def test_when_ebay_refuses_the_price_is_saved_and_the_old_ebay_price_is_named(client, ebay):
    card_id = listed_card(client)

    def refuse(*_args):
        raise EbayError("TEST", "eBay said no.", 400)

    ebay.update_offer = refuse
    saved = client.put(f"/api/inventory/cards/{card_id}", json={"listed_price_cents": 2500}).json()
    assert saved["listed_price_cents"] == 2500
    [problem] = saved["ebay_price_problems"]
    assert problem.startswith("CL-000001: the price on eBay is still $19.99.")
    assert live_price(ebay) == "19.99"


def test_after_a_restore_a_new_price_is_saved_but_not_sent_to_ebay(client, ebay):
    card_id = listed_card(client)
    with client.app.state.session_factory() as session:
        session.add(RestoreNote(backup_name="CARDLOT-backup-TEST.zip", ebay_hold=True))
        session.commit()
    saved = client.put(f"/api/inventory/cards/{card_id}", json={"listed_price_cents": 2500}).json()
    [problem] = saved["ebay_price_problems"]
    assert saved["listed_price_cents"] == 2500 and "after a restore" in problem
    assert live_price(ebay) == "19.99"


def test_a_card_in_an_open_whatnot_show_cannot_go_on_ebay(client, ebay):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    with session_scope(client.app.state.session_factory) as session:
        user = session.scalars(select(User)).first()
        create_show(session, user, "TEST show", date.today(), [PickedCard(card_id, 2000)])
    refused = list_it(client, card_id)
    assert refused.status_code == 400 and "Whatnot show" in refused.json()["detail"]
    with client.app.state.session_factory() as session:
        assert session.get(Card, card_id).status == CardStatus.HOLD


@pytest.mark.parametrize("how", ["sold at the booth", "put in a Whatnot show"])
def test_a_card_that_leaves_while_ebay_publishes_it_does_not_come_back_as_listed(client, ebay, how):
    connect(client)
    card_id = add_card(client)
    add_photo(client, card_id)
    publish = ebay.publish_offer

    def leaves_while_publishing(token, offer_id):
        with client.app.state.session_factory() as session:
            if how == "sold at the booth":
                card = session.get(Card, card_id)
                card.status, card.sold_channel = CardStatus.SOLD, Channel.IN_PERSON
            else:
                create_show(
                    session,
                    session.scalars(select(User)).first(),
                    "TEST show",
                    date.today(),
                    [PickedCard(card_id, 2000)],
                )
            session.commit()
        return publish(token, offer_id)

    ebay.publish_offer = leaves_while_publishing
    refused = list_it(client, card_id)
    assert refused.status_code == 400 and "Still live on eBay" in refused.json()["detail"]
    with client.app.state.session_factory() as session:
        card = session.get(Card, card_id)
        assert card.status == (CardStatus.SOLD if how == "sold at the booth" else CardStatus.LISTED)
        [row] = session.scalars(select(StillLiveOnEbay).where(StillLiveOnEbay.card_id == card_id)).all()
        assert row.ebay_offer_id and row.ebay_item_id and row.ended_at is None
