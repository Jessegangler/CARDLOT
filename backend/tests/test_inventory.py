"""Editing a card's details: PUT /api/inventory/cards/{id} (issue 49)."""

from conftest import sign_in
from sqlalchemy import select

from cardlot.models import AuditLog


def bought_card(client, headers):
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": "TEST Rookie", "price_cents": 1500}],
        "cards_total_cents": 1500,
        "payment": {"method": "bank"},
    }
    return client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"][0]


def test_only_the_sent_fields_change_and_each_change_is_audited(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    changes = {"location": " Binder 2 ", "listed_price_cents": 2500, "listed_date": "2026-12-05", "sport": "Hockey"}
    saved = client.put(f"/api/inventory/cards/{card['id']}", json=changes, headers=headers)
    assert saved.status_code == 200
    assert saved.json() == card | changes | {"location": "Binder 2"}

    cleared = client.put(f"/api/inventory/cards/{card['id']}", json={"listed_date": None}, headers=headers).json()
    assert cleared["listed_date"] is None and cleared["listed_price_cents"] == 2500

    with client.app.state.session_factory() as session:
        details = list(session.scalars(select(AuditLog.detail).where(AuditLog.action == "card.edit")))
    assert len(details) == 2
    assert "location: (blank) -> Binder 2" in details[0] and details[1].endswith("listed_date: 2026-12-05 -> (blank)")


def test_cost_and_status_stay_read_only(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    body = {"cost_cents": 1, "status": "sold", "times_shown": 9, "description": "TEST Rookie Auto"}
    saved = client.put(f"/api/inventory/cards/{card['id']}", json=body, headers=headers).json()
    assert saved == card | {"description": "TEST Rookie Auto"}


def test_bad_edits_are_refused(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    url = f"/api/inventory/cards/{card['id']}"
    assert client.put(url, json={"description": "  "}, headers=headers).status_code == 422
    assert client.put(url, json={"location": None}, headers=headers).status_code == 422
    assert client.put(url, json={"listed_price_cents": -1}, headers=headers).status_code == 422
    assert client.put("/api/inventory/cards/999", json={"location": "Box"}, headers=headers).status_code == 404

    accountant = sign_in(client, "test-accountant")
    assert client.put(url, json={"location": "Box"}, headers=accountant).status_code == 403
