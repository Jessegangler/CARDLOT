"""EbayClient over real HTTP, against a small local server that answers like eBay."""

import json
import threading
import urllib.parse
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.ebay import (
    CANCEL_NOT_UNDERSTOOD,
    CONNECTION_FAILED,
    LISTINGS_NOT_UNDERSTOOD,
    NO_CANCELLING_HERE,
    NO_LISTINGS_HERE,
    NOT_APPROVED,
    SCOPE_SOLD_PRICES,
    EbayAddresses,
    EbayClient,
    EbayError,
    OwnListing,
)
from cardlot.ebay_limits import NOT_TOLD_YET, SLOW_DOWN, SWITCHED_OFF, CallLimits, Others, taken_by
from cardlot.services import business

TOKEN = {"access_token": "TEST-token", "expires_in": 7200, "refresh_token": "TEST-refresh"}


@pytest.fixture
def server():
    """``server.answers`` maps a path to (status, body); ``server.asked`` lists the (method, path, headers, body)."""

    class Handler(BaseHTTPRequestHandler):
        def answer(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            self.server.asked.append((self.command, self.path, self.headers, body))
            status, answer, *headers = self.server.answers.get(urllib.parse.urlsplit(self.path).path, (204, None))
            self.send_response(status)
            for name, value in (headers[0] if headers else {}).items():
                self.send_header(name, value)
            self.end_headers()
            if answer is not None:
                self.wfile.write(json.dumps(answer).encode())

        do_GET = do_POST = do_PUT = do_DELETE = answer

        def log_message(self, *_args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.asked = []
    server.answers = {"/identity/v1/oauth2/token": (200, TOKEN)}
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture
def client(server):
    base = f"http://127.0.0.1:{server.server_port}"
    addresses = EbayAddresses(api=base, media=base, sign_in="https://ebay.test/authorize", listing="https://ebay.test/")
    return EbayClient("TEST-id", "TEST-secret", "TEST-redirect", "sandbox", addresses)


def test_searches_share_one_token(client, server):
    server.answers["/buy/browse/v1/item_summary/search"] = (200, {"itemSummaries": [{"title": "TEST"}]})
    assert client.listed_now("2025 sam testman") == [{"title": "TEST"}]
    client.listed_now("another")
    tokens = [path for _, path, _, _ in server.asked if path.endswith("/token")]
    assert len(tokens) == 1
    _, path, headers, _ = server.asked[1]
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
    assert query["q"] == ["2025 sam testman"] and query["category_ids"] == ["261328"]
    assert headers["Authorization"] == "Bearer TEST-token"


@pytest.mark.parametrize("path", ["/identity/v1/oauth2/token", "/buy/marketplace_insights/v1_beta/item_sales/search"])
def test_sold_prices_not_approved(client, server, path):
    """eBay may refuse either the token or the search itself."""
    refusal = (
        (400, {"error": "invalid_scope"}) if "token" in path else (403, {"errors": [{"errorId": 1100, "message": "x"}]})
    )
    server.answers[path] = refusal
    with pytest.raises(EbayError) as refused:
        client.recently_sold("anything")
    assert refused.value.code == NOT_APPROVED
    form = urllib.parse.parse_qs(server.asked[0][3].decode())
    assert form["scope"] == [SCOPE_SOLD_PRICES]


def test_signing_in(client, server):
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(client.sign_in_url("TEST-state")).query)
    assert query["redirect_uri"] == ["TEST-redirect"] and query["state"] == ["TEST-state"]
    assert client.exchange_code("v^1.1#TEST") == "TEST-refresh"
    assert urllib.parse.parse_qs(server.asked[0][3].decode())["code"] == ["v^1.1#TEST"]


def test_a_photo_is_sent_whole(client, server):
    server.answers["/commerce/media/v1_beta/image/create_image_from_file"] = (201, {"imageUrl": "https://i.test/1"})
    assert client.upload_image("TEST-token", b"\xff\xd8\xffTEST\r\n", "image/jpeg") == "https://i.test/1"
    _, _, headers, body = server.asked[0]
    assert headers["Content-Type"].startswith("multipart/form-data; boundary=")
    assert b'name="image"' in body and b"\r\n\r\n\xff\xd8\xffTEST\r\n\r\n--" in body


def test_empty_answers_and_no_offers_are_fine(client, server):
    client.save_item("TEST-token", "CL-000001", {"condition": "LIKE_NEW"})
    server.answers["/sell/inventory/v1/offer"] = (404, {"errors": [{"errorId": 25713, "message": "Not found"}]})
    assert client.offers_for("TEST-token", "CL-000001") == []


def test_refusals_say_why(client, server):
    server.answers["/sell/inventory/v1/offer/1/publish"] = (
        400,
        {"errors": [{"errorId": 25002, "message": "The item specific Sport is missing."}]},
    )
    with pytest.raises(EbayError, match="Sport is missing"):
        client.publish_offer("TEST-token", "1")


def test_no_connection():
    nowhere = "http://127.0.0.1:1"
    client = EbayClient("a", "b", "c", "sandbox", EbayAddresses(nowhere, nowhere, nowhere, nowhere))
    with pytest.raises(EbayError) as failed:
        client.listed_now("anything")
    assert failed.value.code == CONNECTION_FAILED


def test_the_environment_must_be_known():
    with pytest.raises(ValueError, match="EBAY_ENV"):
        EbayClient("a", "b", "c", "live")


def test_required_details_are_read_from_ebays_category_aspects(client, server):
    aspects = [
        {"localizedAspectName": "Sport", "aspectConstraint": {"aspectRequired": True}},
        {"localizedAspectName": "Team", "aspectConstraint": {"aspectRequired": False}},
        {"localizedAspectName": "TEST Type", "aspectConstraint": {"aspectRequired": True}},
        {"localizedAspectName": "TEST no constraint"},
    ]
    path = "/commerce/taxonomy/v1/category_tree/0/get_item_aspects_for_category"
    server.answers[path] = (200, {"aspects": aspects})
    assert client.required_details() == ["Sport", "TEST Type"]
    _, asked, headers, _ = server.asked[-1]
    assert urllib.parse.parse_qs(urllib.parse.urlsplit(asked).query) == {"category_id": ["261328"]}
    assert headers["Authorization"] == "Bearer TEST-token"


# eBay's call limits (#275)


def test_after_ebay_says_slow_down_nothing_is_sent_until_the_wait_is_over(client, server):
    clock = [datetime(2026, 12, 22, 15, 0, tzinfo=UTC)]
    client.limits = CallLimits(now=lambda: clock[0])
    path = "/sell/inventory/v1/offer/1/publish"
    server.answers[path] = (
        429,
        {"errors": [{"errorId": 2001, "message": "Too many requests"}]},
        {"Retry-After": "120"},
    )
    with pytest.raises(EbayError) as first:
        client.publish_offer("TEST-token", "1")
    assert first.value.code == SLOW_DOWN and "Trying again at 10:02 AM" in str(first.value)
    asked = len(server.asked)
    with pytest.raises(EbayError, match="slow down"):
        client.publish_offer("TEST-token", "1")
    assert len(server.asked) == asked  # nothing went to eBay
    server.answers[path] = (200, {"listingId": "TEST-1"})
    clock[0] += timedelta(minutes=3)
    assert client.publish_offer("TEST-token", "1") == "TEST-1"


def test_the_time_to_try_again_is_on_the_business_clock(tmp_path):
    client = EbayClient("TEST-id", "TEST-secret", "TEST-name", "sandbox")
    app = create_app(f"sqlite:///{tmp_path}/books.db", ebay=client)
    with session_scope(app.state.session_factory) as session:
        details = business.profile(session)
        details.time_zone = "pacific"
        session.add(details)
    client.limits._now = lambda: datetime(2026, 12, 22, 15, 0, tzinfo=UTC)
    assert client.limits.slow_down("/buy/browse/v1/item_summary/search", None).endswith("8:00 AM.")


def test_without_a_time_from_ebay_it_waits_an_hour():
    clock = [datetime(2026, 12, 22, 15, 0, tzinfo=UTC)]
    limits = CallLimits(now=lambda: clock[0])
    assert limits.slow_down("/buy/browse/v1/item_summary/search", None).endswith("11:00 AM.")
    clock[0] += timedelta(minutes=59)
    assert limits.before_call("/buy/browse/v1/item_summary/search")
    assert limits.before_call("/sell/inventory/v1/offer") is None  # another API is not held up
    clock[0] += timedelta(minutes=2)
    assert limits.before_call("/buy/browse/v1/item_summary/search") is None


def test_figures_stop_well_short_of_the_days_limit_and_listings_keep_going():
    clock = [datetime(2026, 12, 22, 15, 0, tzinfo=UTC)]
    limits = CallLimits(now=lambda: clock[0])
    traffic = "/sell/analytics/v1/traffic_report"
    allowed = sum(limits.before_call(traffic) is None for _ in range(100))
    assert allowed == 75 and "today's share" in limits.before_call(traffic)
    assert limits.before_call("/sell/inventory/v1/offer") is None
    clock[0] += timedelta(days=1)  # a new day on eBay's clock
    assert limits.before_call(traffic) is None


# Several businesses on one server share the day's calls (#444)

TRAFFIC = "/sell/analytics/v1/traffic_report"  # 100 calls a day, of which CARDLOT uses 75
DAY = "2026-12-22"


def one_of_several():
    limits = CallLimits(now=lambda: datetime(2026, 12, 22, 15, 0, tzinfo=UTC))
    limits.share()
    return limits


def count_allowed(limits):
    return sum(limits.before_call(TRAFFIC) is None for _ in range(100))


def test_a_busy_business_leaves_the_others_their_share():
    busy, quiet = one_of_several(), one_of_several()
    assert busy.before_call(TRAFFIC) == NOT_TOLD_YET  # it can't know yet what is left
    busy.hear(Others(3, DAY, taken_by([{}, {}], 3)), {})
    assert count_allowed(busy) == 51  # 75, less the 12 that each of the other two can count on
    quiet.hear(Others(3, DAY, taken_by([busy.say()[1], {}], 3)), {})
    assert count_allowed(quiet) == 12
    yesterday = one_of_several()
    yesterday.hear(Others(3, "2026-12-21", {TRAFFIC: 75}), {})
    assert count_allowed(yesterday) == 51


def test_when_ebay_tells_one_to_slow_down_all_of_them_do():
    first, second = one_of_several(), one_of_several()
    for limits in (first, second):
        limits.hear(Others(2, DAY, {}), {})
    first.slow_down(TRAFFIC, None)
    second.hear(Others(2, DAY, {}), first.say()[2])
    assert "slow down" in second.before_call(TRAFFIC)


def test_a_business_cut_off_from_ebay_stays_off_and_still_checks_notices(tmp_path):
    limits = one_of_several()
    limits.keep_in(tmp_path)
    limits.hear(Others(2, DAY, {}), {})
    limits.switch(off=True)
    started_again = one_of_several()
    started_again.keep_in(tmp_path)
    for each in (limits, started_again):
        assert each.before_call(TRAFFIC) == each.before_call("/sell/not/in/the/list") == SWITCHED_OFF
        assert each.before_call("/commerce/notification/v1/public_key/TEST") is None


# Cancelling an order (#231, step 4)


@pytest.fixture
def cancelling(server):
    base = f"http://127.0.0.1:{server.server_port}"
    return EbayClient(
        "TEST-id", "TEST-secret", "x", "production", EbayAddresses(base, base, base, base, "", f"{base}/graphql")
    )


def test_an_order_is_cancelled_as_out_of_stock_and_never_listed_again(cancelling, server):
    done = {"__typename": "CreateOrderCancellationSuccess", "orderCancellation": {"cancellationId": "TEST-C1"}}
    server.answers["/graphql"] = (200, {"data": {"createOrderCancellation": done}})
    assert cancelling.cancel_order("TEST-token", "TEST-ORDER-1") == "TEST-C1"
    ((method, _, headers, body),) = server.asked
    assert method == "POST" and headers["X-EBAY-C-MARKETPLACE-ID"] == "EBAY_US"
    sent = json.loads(body)
    assert sent["variables"] == {
        "input": {"orderId": "TEST-ORDER-1", "contractCancellationReason": "OUT_OF_STOCK", "relistAllItems": False}
    }
    assert "TEST-ORDER-1" not in sent["query"] and "buyer" not in sent["query"]


@pytest.mark.parametrize(
    ("answer", "code"),
    [
        (
            {
                "data": {
                    "createOrderCancellation": {
                        "__typename": "OrderNotFoundError",
                        "errorCode": "X",
                        "errorMessage": "x",
                    }
                }
            },
            "OrderNotFoundError",
        ),
        ({"data": {"createOrderCancellation": {"__typename": "SomethingNew"}}}, CANCEL_NOT_UNDERSTOOD),
        ({"data": None, "errors": [{"message": "TEST validation"}]}, CANCEL_NOT_UNDERSTOOD),
        ({"errors": [{"message": "Too many requests"}]}, SLOW_DOWN),
    ],
)
def test_anything_but_success_is_an_error(cancelling, server, answer, code):
    server.answers["/graphql"] = (200, answer)
    with pytest.raises(EbayError) as refused:
        cancelling.cancel_order("TEST-token", "TEST-ORDER-1")
    assert refused.value.code == code


def test_the_pretend_site_cancels_nothing(client, server):
    with pytest.raises(EbayError) as refused:
        client.cancel_order("TEST-token", "TEST-ORDER-1")
    assert refused.value.code == NO_CANCELLING_HERE and server.asked == []


# Our own live listings (#474)


def listings_page(rows, cursor=None):
    found = {"__typename": "SellerListings", "listings": rows, "pagination": {"nextCursor": cursor}}
    return {"data": {"sellerListingSearch": {"activeListings": found}}}


def live_listing(item_id, title, *skus):
    listing = {"items": [{"sku": sku} for sku in skus], "sellerProduct": {"title": title}}
    return {"listingId": item_id, "listing": listing}


class Pages(dict):
    """Gives the next page at every question."""

    def __init__(self, *pages):
        super().__init__()
        self.pages = list(pages)

    def get(self, *_):
        return 200, self.pages.pop(0)


def test_all_pages_of_our_live_listings_are_read(cancelling, server):
    server.answers = Pages(
        listings_page([live_listing("110000000001", "TEST one", " CL-000001 ")], "TEST-next"),
        listings_page([live_listing("110000000002", "TEST choices", None, "B"), {"listingId": "110000000003"}]),
    )
    assert cancelling.live_listings("TEST-token") == [
        OwnListing("110000000001", "TEST one", ("CL-000001",), has_choices=False),
        OwnListing("110000000002", "TEST choices", ("B",), has_choices=True),
        OwnListing("110000000003", "", (), has_choices=False),
    ]
    first, second = (json.loads(body)["variables"]["input"] for _, _, _, body in server.asked)
    assert first["pagination"] == {"maxPageSize": 200} and first["filters"] == {"marketplaces": ["EBAY_US"]}
    assert second["pagination"] == {"pageCursor": "TEST-next", "pageIndex": 1}
    query = json.loads(server.asked[0][3])["query"].lower()
    assert "mutation" not in query and "price" not in query and "buyer" not in query
    # Counted by itself, so that it never uses up the few cancellations of a day.
    assert cancelling.limits.used_today("/graphql/sellerListingSearch") == 2
    assert cancelling.limits.used_today("/graphql") == 0


@pytest.mark.parametrize(
    ("second_page", "code"),
    [
        ({"errors": [{"message": "Too many requests"}]}, SLOW_DOWN),
        ({**listings_page([]), "errors": [{"message": "TEST a part is missing"}]}, LISTINGS_NOT_UNDERSTOOD),
        ({"data": None}, LISTINGS_NOT_UNDERSTOOD),
    ],
)
def test_half_a_list_of_listings_is_refused(cancelling, server, second_page, code):
    server.answers = Pages(listings_page([live_listing("110000000001", "TEST")], "TEST-next"), second_page)
    with pytest.raises(EbayError) as refused:
        cancelling.live_listings("TEST-token")
    assert refused.value.code == code


def test_the_pretend_site_has_no_listings_to_match(client, server):
    with pytest.raises(EbayError) as refused:
        client.live_listings("TEST-token")
    assert refused.value.code == NO_LISTINGS_HERE and server.asked == []


def test_requests_about_lost_mail_come_from_every_group_and_page(cancelling, server):
    """In the words of eBay's own schema (#318)."""

    def page(found, cursor=None):
        result = {"__typename": "SellerOrderInquiries", "orderInquiries": found, "pagination": {"nextCursor": cursor}}
        return {"data": {"sellerOrderInquiries": result}}

    line = {"orderLineItem": {"orderReference": {"orderId": "TEST-ORDER-1"}}}
    asked = {"inquiryId": "TEST-1", "createdAt": "2026-12-20T10:00:00.000Z", "lineItems": [line]}
    server.answers["/graphql"] = (200, page([asked | {"status": {"code": "CLOSED"}}]))
    (found,) = cancelling.not_received_requests("TEST-token", datetime(2026, 12, 1, tzinfo=UTC))
    assert (found.inquiry_id, found.order_id, found.is_closed) == ("TEST-1", "TEST-ORDER-1", True)
    sent = [json.loads(body)["variables"]["input"]["initialPage"]["filter"] for *_, body in server.asked]
    assert [one["presets"] for one in sent] == ["AWAITING_ACTION_FROM_SELLER", "AWAITING_ACTION_FROM_EBAY", "CLOSED"]
    assert sent[0]["createdBetween"]["startDateTime"] == "2026-12-01T00:00:00.000Z"
    assert "buyer" not in server.asked[0][3].decode().lower()

    refused = {"__typename": "OrderInquiryInvalidDateRangeError", "errorCode": "TEST", "errorMessage": "Too long ago."}
    server.answers["/graphql"] = (200, {"data": {"sellerOrderInquiries": refused}})
    with pytest.raises(EbayError, match="Too long ago"):
        cancelling.not_received_requests("TEST-token", datetime(2026, 12, 1, tzinfo=UTC))


def test_a_pick_your_card_listing_goes_through_its_group(server, client):
    """Calls and bodies as in eBay's Inventory API."""
    inventory = "/sell/inventory/v1"
    server.answers[f"{inventory}/offer/publish_by_inventory_item_group"] = (200, {"listingId": "110000000001"})
    server.answers[f"{inventory}/inventory_item/CL-000001"] = (200, {"inventoryItemGroupKeys": ["TEST-key"]})
    client.save_item_group("TEST-token", "TEST-key", {"variantSKUs": ["CL-000001"]})
    assert client.publish_item_group("TEST-token", "TEST-key") == "110000000001"
    assert client.item_groups("TEST-token", "CL-000001") == ["TEST-key"]
    server.answers[f"{inventory}/inventory_item_group/TEST-key"] = (200, {"variantSKUs": ["CL-000001"]})
    assert client.items_in_group("TEST-token", "TEST-key") == ["CL-000001"]
    client.delete_offer("TEST-token", "TEST-offer")
    client.withdraw_item_group("TEST-token", "TEST-key")
    client.delete_item_group("TEST-token", "TEST-key")
    assert [(method, path.removeprefix(inventory)) for method, path, *_ in server.asked] == [
        ("PUT", "/inventory_item_group/TEST-key"),
        ("POST", "/offer/publish_by_inventory_item_group"),
        ("GET", "/inventory_item/CL-000001"),
        ("GET", "/inventory_item_group/TEST-key"),
        ("DELETE", "/offer/TEST-offer"),
        ("POST", "/offer/withdraw_by_inventory_item_group"),
        ("DELETE", "/inventory_item_group/TEST-key"),
    ]
    key = {"inventoryItemGroupKey": "TEST-key", "marketplaceId": "EBAY_US"}
    assert [json.loads(body) for method, _, _, body in server.asked if method == "POST"] == [key, key]
