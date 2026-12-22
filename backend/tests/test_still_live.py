"""The "Still live on eBay" list (#231, step 1). Every card is made up."""

import pytest
from conftest import sign_in
from test_card_shows import URL, bought, opened, sale

from cardlot.models import Card, CardStatus
from cardlot.services.sabo_watches import BY_KEY

LIST = "/api/sabo/still-live"


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def listed(client, card_id, item=""):
    with client.app.state.session_factory() as session:
        card = session.get(Card, card_id)
        card.status, card.ebay_item_id = CardStatus.LISTED, item
        session.commit()


def watch_count(client):
    with client.app.state.session_factory() as session:
        return BY_KEY["still_live_on_ebay"].count(session, None, None)


def test_a_listed_card_sold_at_a_show_waits_until_its_listing_is_ticked_off(client, headers):
    first, second, third = bought(client, headers, "TEST A", "TEST B", "TEST C")
    listed(client, first, "123456789012")
    listed(client, second)
    path = f"{URL}/{opened(client, headers)['id']}"
    sold = client.post(f"{path}/sales", json=sale(first, second, third), headers=headers)
    assert sold.status_code in (200, 201), sold.text
    rows = client.get(LIST, headers=headers).json()
    assert [(row["serial"], row["how"], row["link"], row["say"]) for row in rows] == [
        (
            rows[0]["serial"],
            "sold in person or at a card show",
            "https://www.ebay.com/itm/123456789012",
            "This card is live on eBay. End the listing now.",
        ),
        (
            rows[1]["serial"],
            "sold in person or at a card show",
            "https://www.ebay.com/sh/lst/active",
            "This card is marked Listed. Check eBay.",
        ),
    ]
    assert [row["card_id"] for row in rows] == [first, second]
    assert watch_count(client) == 2

    accountant = sign_in(client, "test-accountant")
    assert client.post(f"{LIST}/{rows[0]['id']}/ended", headers=accountant).status_code == 403
    assert client.post(f"{LIST}/{rows[0]['id']}/ended", headers=headers).json() == {"ended": True}
    again = client.post(f"{LIST}/{rows[0]['id']}/ended", headers=headers)
    assert again.status_code == 400 and "already ticked off" in again.json()["detail"]
    assert [row["card_id"] for row in client.get(LIST, headers=headers).json()] == [second]
    assert client.post(f"{LIST}/999/ended", headers=headers).status_code == 404


def test_an_undone_sale_puts_the_card_back_and_off_the_list(client, headers):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id, "123456789012")
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(card_id), headers=headers)
    assert len(client.get(LIST, headers=headers).json()) == 1
    client.delete(f"{path}/sales/test-sale-1", headers=headers)
    assert client.get(LIST, headers=headers).json() == []
    assert watch_count(client) == 0


def test_moving_a_listed_card_to_hold_puts_it_on_the_list_once(client, headers):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id, "123456789012")
    body = {"card_ids": [card_id], "changes": {"status": "hold"}}
    moved = client.patch("/api/inventory/cards/bulk", json=body, headers=headers)
    assert moved.status_code == 200, moved.text
    [row] = client.get(LIST, headers=headers).json()
    assert (row["card_id"], row["how"]) == (card_id, "taken off")
    client.patch("/api/inventory/cards/bulk", json=body, headers=headers)
    assert len(client.get(LIST, headers=headers).json()) == 1
