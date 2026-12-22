"""Sales waiting for payment (#272, part 4). Made-up buyers and cards only."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import func, select

from cardlot.models import Card, CardStatus, JournalEntry, Role, Sale
from cardlot.services.auth import create_user

URL = "/api/sales/waiting"


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def bought(client, headers, *titles):
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": title, "price_cents": 2000} for title in titles],
        "cards_total_cents": 2000 * len(titles),
        "payment": {"method": "bank"},
    }
    saved = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"]
    return [card["id"] for card in saved]


def body(*card_ids, state="OH", **more):
    return {
        "buyer_name": "TEST Buyer",
        "buyer_state": state,
        "payment_method": "paypal",
        "cards": [{"card_id": card_id, "price_cents": 5000} for card_id in card_ids],
        **more,
    }


def counts(client):
    with client.app.state.session_factory() as session:
        entries = session.scalar(select(func.count()).select_from(JournalEntry))
        sold = session.scalar(select(func.count()).select_from(Card).where(Card.status == CardStatus.SOLD))
        return entries, sold


def test_waiting_books_nothing_and_paid_books_once_on_the_day_paid(client, headers):
    card_id, other = bought(client, headers, "TEST A", "TEST B")
    before = counts(client)
    made = client.post(URL, json=body(card_id), headers=headers)
    assert made.status_code == 201, made.text
    assert made.json()["total_cents"] == 5000  # Ohio: no tax
    assert counts(client) == before  # nothing booked, nothing sold
    assert client.get(f"{URL}/cards", headers=headers).json() == {str(card_id): "TEST Buyer"}

    # Another partner opens it after a refresh and changes it.
    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    partner = sign_in(client, "test-partner")
    [shown] = client.get(URL, headers=partner).json()
    changed = client.put(f"{URL}/{shown['id']}", json=body(card_id, other, state="MI", version=1), headers=partner)
    assert changed.json()["total_cents"] == 10000 + 600 and changed.json()["version"] == 2
    stale = client.put(f"{URL}/{shown['id']}", json=body(card_id, version=1), headers=headers)
    assert stale.status_code == 409

    paid = client.post(f"{URL}/{shown['id']}/paid", json={"paid_on": "2026-12-20"}, headers=headers)
    assert paid.status_code == 200, paid.text
    again = client.post(f"{URL}/{shown['id']}/paid", json={"paid_on": "2026-12-21"}, headers=headers)
    assert again.json() == paid.json()  # pressed twice, booked once
    with client.app.state.session_factory() as session:
        entry = session.get(JournalEntry, paid.json()["entry_id"])
        assert str(entry.entry_date) == "2026-12-20"
        assert session.scalar(select(func.count()).select_from(Sale)) == 1
    assert client.get(URL, headers=headers).json() == []


def test_a_cancelled_sale_leaves_everything_as_it_was(client, headers):
    [card_id] = bought(client, headers, "TEST A")
    before = counts(client)
    sale_id = client.post(URL, json=body(card_id), headers=headers).json()["id"]
    assert client.post(f"{URL}/{sale_id}/cancel", headers=headers).json() == {"cancelled": True}
    assert counts(client) == before and client.get(URL, headers=headers).json() == []
    refused = client.post(f"{URL}/{sale_id}/paid", json={"paid_on": "2026-12-20"}, headers=headers)
    assert refused.status_code == 400 and "cancelled" in refused.json()["detail"]


def test_a_card_sold_elsewhere_blocks_paid(client, headers):
    [card_id] = bought(client, headers, "TEST A")
    sale_id = client.post(URL, json=body(card_id), headers=headers).json()["id"]
    with client.app.state.session_factory() as session:
        session.get(Card, card_id).status = CardStatus.SOLD
        session.commit()
    [shown] = client.get(URL, headers=headers).json()
    assert shown["gone"] == ["CL-000001"]
    refused = client.post(f"{URL}/{sale_id}/paid", json={"paid_on": "2026-12-20"}, headers=headers)
    assert refused.status_code == 400 and "left another way" in refused.json()["detail"]


def test_what_is_refused(client, headers):
    [card_id] = bought(client, headers, "TEST A")
    assert client.post(URL, json=body(), headers=headers).status_code == 400
    assert client.post(URL, json=body(card_id, card_id), headers=headers).status_code == 400
    assert client.post(URL, json=body(card_id, state="Ohio"), headers=headers).status_code == 422
    assert client.post(URL, json={**body(card_id), "payment_method": "bank"}, headers=headers).status_code == 400
    accountant = sign_in(client, "test-accountant")
    assert client.post(URL, json=body(card_id), headers=accountant).status_code == 403
