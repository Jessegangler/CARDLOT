"""Several of the same card in one eBay listing, and what eBay charges for one (#477), with a stand-in for eBay.
Made-up data only."""

from itertools import count

import pytest
from conftest import sign_in
from test_card_shows import URL, opened, sale
from test_ebay_sale_kinds import order
from test_ebay_terms import ITEM, AuctionEbay, card_of, put_up, ready_card
from test_sabo import app_client, connect, list_it

from cardlot.db import session_scope
from cardlot.models import Card
from cardlot.services import ebay_orders
from cardlot.services.chart import add_recommended_accounts

SERIAL = "CL-000001"
STILL_LIVE = "/api/sabo/still-live"
NUMBERS = count(1)


class QuantityEbay(AuctionEbay):
    """Counts down as eBay does when it sells."""

    def __init__(self):
        super().__init__()
        self.orders, self.fees = [], []
        self.meanwhile = lambda: None  # what happens here while eBay is slow

    def changed_orders(self, _token, _since):
        return self.orders

    def publish_offer(self, token, offer_id):
        self.meanwhile()
        return super().publish_offer(token, offer_id)

    def sells(self, count):
        """CARDLOT hears of it only when the order comes in."""
        offer = self.offers[0]
        offer["availableQuantity"] -= count
        offer["listing"]["soldQuantity"] = offer["listing"].get("soldQuantity", 0) + count

    def listing_fees(self, _token, offer_id):
        assert offer_id == "TEST-offer"
        return self.fees


@pytest.fixture
def ebay():
    return QuantityEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    with session_scope(client.app.state.session_factory) as session:
        add_recommended_accounts(session)
    client.headers = sign_in(client, "test-approver")
    connect(client)
    return client


@pytest.fixture
def group(client):
    return ready_card(client, group_count=5)


def sold_at_a_show(client, card_id, times=1):
    path = f"{URL}/{opened(client, client.headers)['id']}/sales"
    for _ in range(times):
        answer = client.post(path, json=sale(card_id, key=f"test-sale-{next(NUMBERS)}"), headers=client.headers)
        assert answer.status_code in (200, 201), answer.text


def switch_on(client):
    assert client.put("/api/sabo/ebay-auto-end", json={"on": True}).status_code == 200


def order_comes(client, ebay, count, cancelled=False):
    line = {"sku": SERIAL, "legacyItemId": ITEM, "quantity": count}
    ebay.orders = [order(line, cancelled=cancelled)]
    with session_scope(client.app.state.session_factory) as session:
        ebay_orders.check_orders(session, ebay)


def test_a_group_goes_up_with_its_number(client, ebay, group):
    assert put_up(client, group, 500, quantity=3)["how"] == "Fixed price, 3 for sale"
    [offer] = ebay.offers
    assert (offer["availableQuantity"], offer["pricingSummary"]["price"]["value"]) == (3, "5.00")
    assert ebay.items[SERIAL]["availability"]["shipToLocationAvailability"]["quantity"] == 3


@pytest.mark.parametrize(
    ("terms", "why"),
    [
        ({"quantity": 6}, "1 to 5 of CL-000001"),
        ({"quantity": 0}, "1 to 5 of CL-000001"),
        ({"quantity": 2, "sell_as": "auction", "days": 7}, "sells one card"),
    ],
)
def test_more_than_are_here_never_go_up(client, ebay, group, terms, why):
    refused = list_it(client, group, 999, **terms)
    assert refused.status_code == 400 and why in refused.json()["detail"]
    assert ebay.offers == []


def test_a_copy_sold_elsewhere_lowers_the_number_on_ebay(client, ebay, group):
    put_up(client, group, 500, quantity=4)
    sold_at_a_show(client, group)
    assert client.get(STILL_LIVE).json() == []  # 4 are left for the 4 on eBay
    sold_at_a_show(client, group)
    [row] = client.get(STILL_LIVE).json()
    assert row["lower_to"] == 3 and "3 are left here" in row["say"]
    assert client.post(f"{STILL_LIVE}/{row['id']}/end").status_code == 200
    assert (ebay.offers[0]["availableQuantity"], ebay.withdrawn) == (3, [])
    assert client.get(STILL_LIVE).json() == []
    assert card_of(client, group)["ebay_how"] == "Fixed price, 3 for sale"


def test_the_switch_lowers_it_too_and_ends_it_with_the_last_copy(client, ebay, group):
    put_up(client, group, 500, quantity=5)
    switch_on(client)
    for left in (4, 3, 2, 1):
        sold_at_a_show(client, group)
        assert (ebay.offers[0]["availableQuantity"], ebay.withdrawn) == (left, [])
    sold_at_a_show(client, group)
    assert ebay.withdrawn == ["TEST-offer"]


def test_a_sale_on_ebay_that_cardlot_has_not_heard_of_counts_as_gone(client, ebay, group):
    put_up(client, group, 500, quantity=5)
    switch_on(client)
    ebay.sells(2)
    sold_at_a_show(client, group)
    assert ebay.offers[0]["availableQuantity"] == 2  # five, less one at the show, less the two eBay sold
    order_comes(client, ebay, 2)
    assert card_of(client, group)["ebay_how"] == "Fixed price, 2 for sale"
    sold_at_a_show(client, group)
    assert ebay.offers[0]["availableQuantity"] == 1


def test_a_new_price_never_puts_sold_copies_back_up(client, ebay, group):
    put_up(client, group, 500, quantity=5)
    sold_at_a_show(client, group, times=2)
    answer = client.put(f"/api/inventory/cards/{group}", json={"listed_price_cents": 600}).json()
    assert answer["ebay_price_problems"] == []
    offer = ebay.offers[0]
    assert (offer["pricingSummary"]["price"]["value"], offer["availableQuantity"]) == ("6.00", 3)


def test_when_all_that_went_up_are_sold_the_rest_can_go_up_again(client, ebay, group):
    put_up(client, group, 500, quantity=2)
    ebay.sells(2)
    order_comes(client, ebay, 2)
    assert card_of(client, group)["status"] == "hold"
    order_comes(client, ebay, 2, cancelled=True)
    assert card_of(client, group)["status"] == "listed"
    order_comes(client, ebay, 2)
    ebay.offers.clear()
    refused = list_it(client, group, 500, quantity=4)
    assert "1 to 3 of CL-000001" in refused.json()["detail"]  # two wait for eBay's buyers
    with session_scope(client.app.state.session_factory) as session:
        assert session.get(Card, group).group_count == 5


def test_a_copy_that_left_while_ebay_was_slow_is_on_the_list(client, ebay, group):
    def sold_meanwhile():
        with session_scope(client.app.state.session_factory) as session:
            session.get(Card, group).group_count = 4

    ebay.meanwhile = sold_meanwhile
    answer = list_it(client, group, 500, quantity=5)
    assert answer.status_code == 400 and "left while eBay was putting it up" in answer.json()["detail"]
    [row] = client.get(STILL_LIVE).json()
    assert row["lower_to"] == 4


def test_the_last_copy_is_listed_again_as_one(client, ebay, group):
    put_up(client, group, 500, quantity=5)
    with session_scope(client.app.state.session_factory) as session:
        session.get(Card, group).group_count = 1
    body = {"name": "TEST stream", "show_date": "2026-12-20", "cards": [{"card_id": group, "listed_cents": 1000}]}
    show = client.post("/api/whatnot/shows", json=body).json()
    [row] = client.get(STILL_LIVE).json()
    assert client.post(f"{STILL_LIVE}/{row['id']}/end").status_code == 200
    assert ebay.withdrawn == ["TEST-offer"]  # on a show's list it isn't for sale on eBay as well
    results = {"results": [{"card_id": group, "result": "no_bids"}]}
    assert client.post(f"/api/whatnot/shows/{show['id']}/results", json=results).status_code in (200, 201)
    [offered] = client.get("/api/sabo/list-again").json()
    assert client.post(f"/api/sabo/list-again/{offered['id']}").status_code == 200
    assert ebay.offers[0]["availableQuantity"] == 1


def test_what_ebay_charges_is_asked_without_putting_the_card_up(client, ebay, group):
    def fee(name, value):
        return {"feeType": name, "amount": {"currency": "USD", "value": value}}

    ebay.fees = [fee("InsertionFee", "0.0"), fee("ReservePriceFee", "5.0")]
    body = {"card_id": group, "price_cents": 999, "sell_as": "auction", "days": 7, "reserve_cents": 2000}
    answer = client.post("/api/sabo/listing-fees", json=body)
    assert answer.json() == [{"name": "ReservePriceFee", "amount_cents": 500}]
    assert (ebay.published, card_of(client, group)["status"]) == ([], "hold")
    put_up(client, group, 999, sell_as="auction", days=7, reserve_cents=2000)
    assert (len(ebay.offers), ebay.published) == (1, ["TEST-offer"])
