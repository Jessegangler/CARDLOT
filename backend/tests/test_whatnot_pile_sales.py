"""Low-value cards sold by count on a Whatnot stream (#376). Synthetic data only."""

import pytest
from conftest import sign_in

SHOWS = "/api/whatnot/shows"
PILE = "/api/inventory/low-value"
LOT = "TEST box"


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def stream(client, headers):
    """100 low-value cards for $10.00, 40 of them for $4.00 from one lot, and a stream with no other cards."""
    paid = {"payment": {"method": "bank"}, "post_now": True}
    for lot, cards in ((LOT, 40), ("", 60)):
        body = {"move_date": "2026-12-01", "cards": cards, "cost_cents": cards * 10, "lot": lot} | paid
        assert client.post(f"{PILE}/add", json=body, headers=headers).status_code == 201
    show = client.post(SHOWS, json={"name": "TEST show", "show_date": "2026-12-20", "cards": []}, headers=headers)
    assert show.status_code == 201, show.text
    return f"{SHOWS}/{show.json()['id']}"


def sell(client, headers, stream, cards, cents, lot=""):
    body = {"cards": cards, "sold_cents": cents, "lot": lot}
    return client.post(f"{stream}/pile-sales", json=body, headers=headers)


def pile(client, headers):
    now = client.get(PILE, headers=headers).json()
    return now["cards"], now["cost_cents"], now["books"]["difference_cents"]


def test_sales_by_count_take_their_cards_and_cost_out_and_wait_for_the_payout(client, headers, stream):
    assert sell(client, headers, stream, 25, 1200, LOT).status_code == 201
    [box, mixed] = sell(client, headers, stream, 10, 500).json()["cards"]
    assert (box["pile_cards"], box["mark"], box["mark_cents"], box["card"]["cost_cents"]) == (25, "sold", 1200, 250)
    assert (mixed["pile_cards"], mixed["card"]["lot"]) == (10, "Low-value binders")
    assert pile(client, headers) == (65, 650, 0)  # the binders still hold their cost

    results = [
        {"card_id": row["card"]["id"], "result": "sold", "sold_cents": row["mark_cents"]} for row in (box, mixed)
    ]
    saved = client.post(f"{stream}/results", json={"results": results}, headers=headers)
    assert saved.status_code == 200, saved.text
    done = client.get(stream, headers=headers).json()
    assert [(row["sold_cents"], row["in_books"], row["card"]["status"]) for row in done["cards"]] == [
        (1200, False, "sold"),
        (500, False, "sold"),
    ]
    assert pile(client, headers)[:2] == (65, 650)
    assert sell(client, headers, stream, 1, 100).status_code == 400
    back = client.delete(f"{stream}/pile-sales/{box['card']['id']}", headers=headers)
    assert back.status_code == 400  # the results are saved


def test_more_than_there_are_cannot_be_sold(client, headers, stream):
    assert "Only 100" in sell(client, headers, stream, 101, 500).json()["detail"]
    assert "Only 40" in sell(client, headers, stream, 41, 500, LOT).json()["detail"]
    sell(client, headers, stream, 30, 500, LOT)
    assert "Only 10" in sell(client, headers, stream, 11, 500, LOT).json()["detail"]
    for cards, cents in ((0, 500), (5, 0)):
        assert sell(client, headers, stream, cards, cents).status_code == 400
    assert pile(client, headers) == (70, 700, 0)


def test_a_sale_taken_back_puts_the_cards_back_where_they_came_from(client, headers, stream):
    [sold] = sell(client, headers, stream, 40, 500, LOT).json()["cards"]
    path = f"{stream}/cards/{sold['card']['id']}/mark"
    assert client.put(path, json={"mark": None}, headers=headers).status_code == 400
    back = client.delete(f"{stream}/pile-sales/{sold['card']['id']}", headers=headers)
    assert back.status_code == 200 and back.json()["cards"] == []
    assert pile(client, headers) == (100, 1000, 0)
    assert sell(client, headers, stream, 40, 500, LOT).status_code == 201
