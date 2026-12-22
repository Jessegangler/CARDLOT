"""Selling a card from its own page (#228): its eBay link stays on the card, and a card listed by hand on eBay's own
site can be marked Listed with its link. Made-up cards only."""

import pytest
from conftest import sign_in
from test_sabo import FakeEbay, add_card, app_client

from cardlot.models import Card, CardStatus


@pytest.fixture
def ebay():
    return FakeEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    client.headers = sign_in(client, "test-approver")
    return client


def by_hand(client, card_id, link="https://www.ebay.com/itm/TEST-card/123456789012?hash=x", price_cents=3999):
    return client.post(f"/api/sabo/cards/{card_id}/listed-by-hand", json={"link": link, "price_cents": price_cents})


def test_the_listing_link_stays_on_the_card(client):
    card_id = add_card(client, status=CardStatus.LISTED, listed_price_cents=1999, ebay_item_id="110000000001")
    shown = client.get(f"/api/inventory/cards/{card_id}").json()
    assert shown["ebay_item_id"] == "110000000001"
    assert shown["ebay_url"] == "https://www.ebay.com/itm/110000000001"


def test_a_card_listed_by_hand_is_marked_listed_with_its_link(client):
    card_id = add_card(client)
    done = by_hand(client, card_id)
    assert done.status_code == 200, done.text
    assert (done.json()["status"], done.json()["ebay_item_id"], done.json()["listed_price_cents"]) == (
        "listed",
        "123456789012",
        3999,
    )
    assert done.json()["listed_date"]
    again = by_hand(client, card_id)
    assert again.status_code == 400 and "already has its listing" in again.json()["detail"]


def test_a_listed_card_without_a_link_can_get_one(client):
    card_id = add_card(client, status=CardStatus.LISTED, listed_price_cents=2000)
    assert by_hand(client, card_id, "123456789012", 2000).json()["ebay_item_id"] == "123456789012"


def test_listing_by_hand_needs_a_real_link_and_price_and_a_writer(client):
    card_id = add_card(client)
    assert "Paste the link" in by_hand(client, card_id, "https://www.ebay.com/sch/i.html?q=x").json()["detail"]
    assert "lowest price" in by_hand(client, card_id, price_cents=50).json()["detail"]
    sold = add_card(client, status=CardStatus.SOLD)
    assert by_hand(client, sold).status_code == 400
    accountant = sign_in(client, "test-accountant")
    refused = client.post(
        f"/api/sabo/cards/{card_id}/listed-by-hand",
        json={"link": "123456789012", "price_cents": 2000},
        headers=accountant,
    )
    assert refused.status_code == 403
    with client.app.state.session_factory() as session:
        assert session.get(Card, card_id).status == CardStatus.HOLD
