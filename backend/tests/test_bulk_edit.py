"""Editing many cards at once: PATCH /api/inventory/cards/bulk and its undo (issue 147)."""

import pytest
from conftest import sign_in
from sqlalchemy import func, select

from cardlot.models import Account, AuditLog, Card, CardStatus, JournalEntry
from cardlot.services.feeds import book_balance_cents

BULK = "/api/inventory/cards/bulk"


def bought(client, headers, titles, bought_on="2026-12-01", lot=""):
    purchase = {
        "entry_date": bought_on,
        "lot": lot,
        "reference": "TEST stock",
        "cards": [{"description": title, "price_cents": 1500} for title in titles],
        "cards_total_cents": 1500 * len(titles),
        "payment": {"method": "bank"},
    }
    response = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["cards"]


def books(client):
    """What bulk edit must never change: the inventory account, the number of entries, and every card's cost."""
    with client.app.state.session_factory() as session:
        inventory = session.scalars(select(Account.id).where(Account.code == "1290")).one()
        return (
            book_balance_cents(session, inventory),
            session.scalar(select(func.count()).select_from(JournalEntry)),
            sorted(session.scalars(select(Card.cost_cents))),
        )


def set_status(client, card_id, status):
    with client.app.state.session_factory() as session:
        session.get(Card, card_id).status = status
        session.commit()


def test_many_cards_move_at_once_with_one_audit_entry_each_and_the_books_stay_the_same(client):
    headers = sign_in(client, "test-approver")
    cards = bought(client, headers, [f"TEST Card {n}" for n in range(200)])
    before = books(client)
    body = {"card_ids": [card["id"] for card in cards], "changes": {"location": "Box 3", "status": "listed"}}
    response = client.patch(BULK, json=body, headers=headers)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["changed"] == 200
    assert {(card["location"], card["status"]) for card in result["cards"]} == {("Box 3", "listed")}
    assert books(client) == before
    with client.app.state.session_factory() as session:
        assert session.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "card.edit")) == 200


def test_a_price_moves_by_a_percentage_from_each_cards_own_price(client):
    headers = sign_in(client, "test-approver")
    first, second = bought(client, headers, ["TEST A", "TEST B"])
    client.put(f"/api/inventory/cards/{first['id']}", json={"listed_price_cents": 2000}, headers=headers)
    client.put(f"/api/inventory/cards/{second['id']}", json={"listed_price_cents": 999}, headers=headers)
    body = {"card_ids": [first["id"], second["id"]], "changes": {"price_change_percent": -10}}
    prices = [card["listed_price_cents"] for card in client.patch(BULK, json=body, headers=headers).json()["cards"]]
    assert sorted(prices) == [899, 1800]


@pytest.mark.parametrize("status", [CardStatus.SOLD, CardStatus.AT_GRADER, CardStatus.LOST])
def test_one_card_that_cant_change_stops_them_all_and_is_named(client, status):
    headers = sign_in(client, "test-approver")
    cards = bought(client, headers, ["TEST A", "TEST B", "TEST C"])
    set_status(client, cards[1]["id"], status)
    body = {"card_ids": [card["id"] for card in cards], "changes": {"status": "listed", "location": "Box 9"}}
    response = client.patch(BULK, json=body, headers=headers)
    assert response.status_code == 400
    assert cards[1]["serial"] in response.json()["detail"]
    with client.app.state.session_factory() as session:
        assert {card.location for card in session.scalars(select(Card))} == {""}


def test_what_is_on_the_card_is_filled_in_at_once_and_undone_card_by_card(client):
    headers = sign_in(client, "test-approver")
    first, second = bought(client, headers, ["TEST A", "TEST B"])
    client.put(f"/api/inventory/cards/{first['id']}", json={"team": "TEST Hawks", "is_rookie": True}, headers=headers)
    before = books(client)
    new = {"sport": "Baseball", "team": "TEST Owls", "grader": "PSA", "grade": "10", "is_rookie": False}
    body = {"card_ids": [first["id"], second["id"]], "changes": new}
    result = client.patch(BULK, json=body, headers=headers).json()
    assert [{field: card[field] for field in new} for card in result["cards"]] == [new, new]
    assert books(client) == before
    undone = client.post(f"{BULK}/undo", json={"items": result["undo"]}, headers=headers).json()["cards"]
    assert [(card["team"], card["is_rookie"], card["sport"]) for card in undone] == [
        ("TEST Hawks", True, ""),
        ("", False, ""),
    ]


@pytest.mark.parametrize("status", ["sold", "at_grader", "lost"])
def test_bulk_edit_cant_mark_cards_sold_lost_or_at_the_grader(client, status):
    headers = sign_in(client, "test-approver")
    cards = bought(client, headers, ["TEST A"])
    body = {"card_ids": [cards[0]["id"]], "changes": {"status": status}}
    assert client.patch(BULK, json=body, headers=headers).status_code == 422


def test_bulk_edit_cant_change_cost_purchase_date_or_serial(client):
    headers = sign_in(client, "test-approver")
    cards = bought(client, headers, ["TEST A"])
    before = books(client)
    body = {
        "card_ids": [cards[0]["id"]],
        "changes": {"location": "Box 1", "cost_cents": 1, "purchase_date": "2020-01-01", "serial": "CL-999999"},
    }
    saved = client.patch(BULK, json=body, headers=headers).json()["cards"][0]
    assert saved == cards[0] | {"location": "Box 1"}
    assert books(client) == before


def test_nothing_to_change_or_price_and_percent_together_are_refused(client):
    headers = sign_in(client, "test-approver")
    card_ids = [bought(client, headers, ["TEST A"])[0]["id"]]
    assert client.patch(BULK, json={"card_ids": card_ids, "changes": {}}, headers=headers).status_code == 400
    both = {"listed_price_cents": 500, "price_change_percent": 10}
    assert client.patch(BULK, json={"card_ids": card_ids, "changes": both}, headers=headers).status_code == 400


def test_a_lot_cant_mix_purchase_dates(client):
    headers = sign_in(client, "test-approver")
    early = bought(client, headers, ["TEST A"], bought_on="2026-12-01")[0]
    late = bought(client, headers, ["TEST B"], bought_on="2026-12-05")[0]
    body = {"card_ids": [early["id"], late["id"]], "changes": {"lot": "TEST lot"}}
    assert client.patch(BULK, json=body, headers=headers).status_code == 400


def test_the_accountant_cant_bulk_edit(client):
    cards = bought(client, sign_in(client, "test-approver"), ["TEST A"])
    body = {"card_ids": [cards[0]["id"]], "changes": {"location": "Box 1"}}
    assert client.patch(BULK, json=body, headers=sign_in(client, "test-accountant")).status_code == 403


def test_undo_puts_back_each_cards_own_old_value(client):
    headers = sign_in(client, "test-approver")
    first, second = bought(client, headers, ["TEST A", "TEST B"])
    client.put(f"/api/inventory/cards/{first['id']}", json={"location": "Binder 1"}, headers=headers)
    body = {"card_ids": [first["id"], second["id"]], "changes": {"location": "Box 3", "status": "listed"}}
    undo = client.patch(BULK, json=body, headers=headers).json()["undo"]
    response = client.post(f"{BULK}/undo", json={"items": undo}, headers=headers)
    assert response.status_code == 200, response.text
    after = {card["id"]: (card["location"], card["status"]) for card in response.json()["cards"]}
    assert after == {first["id"]: ("Binder 1", "hold"), second["id"]: ("", "hold")}


def test_undo_refuses_cards_changed_since(client):
    headers = sign_in(client, "test-approver")
    first, second = bought(client, headers, ["TEST A", "TEST B"])
    body = {"card_ids": [first["id"], second["id"]], "changes": {"location": "Box 3"}}
    undo = client.patch(BULK, json=body, headers=headers).json()["undo"]
    client.put(f"/api/inventory/cards/{second['id']}", json={"location": "Shelf"}, headers=headers)
    response = client.post(f"{BULK}/undo", json={"items": undo}, headers=headers)
    assert response.status_code == 400
    assert second["serial"] in response.json()["detail"]
    with client.app.state.session_factory() as session:
        assert session.get(Card, first["id"]).location == "Box 3"


@pytest.mark.parametrize("status", ["sold", "lost", "at_grader"])
def test_undo_cant_set_a_status_that_books_something(client, status):
    headers = sign_in(client, "test-approver")
    (card,) = bought(client, headers, ["TEST A"])
    item = {"id": card["id"], "old": {"status": status}, "now": {"status": "hold"}}
    response = client.post(f"{BULK}/undo", json={"items": [item]}, headers=headers)
    assert response.status_code == 400
    with client.app.state.session_factory() as session:
        assert session.get(Card, card["id"]).status == CardStatus.HOLD
