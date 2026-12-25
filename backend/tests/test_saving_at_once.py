"""Several people saving at the same moment (#81): nothing is lost, sold twice or refused for no reason."""

import threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import sign_in
from sqlalchemy import event, text

from cardlot import deps
from cardlot.models import Card, JournalEntry
from cardlot.permissions import ROUTE_PERMISSIONS

PEOPLE = 6
PURCHASE = {
    "entry_date": "2026-12-01",
    "reference": "TEST stock",
    "cards": [{"description": "TEST card", "price_cents": 500}],
    "cards_total_cents": 500,
    "payment": {"method": "bank"},
}


@pytest.fixture
def office(client):
    """CARDLOT with one server for every request, as it really runs."""
    headers = sign_in(client, "test-approver")
    with client:
        yield client, headers


def all_at_once(office, path, body):
    """Everyone presses Save at the same moment. How often each answer came."""
    client, headers = office
    together = threading.Barrier(PEOPLE)

    def press_save(_person):
        together.wait()
        return client.post(path, json=body, headers=headers).status_code

    with ThreadPoolExecutor(PEOPLE) as people:
        return Counter(people.map(press_save, range(PEOPLE)))


def test_everyones_purchase_is_saved_with_its_own_serial(office):
    assert all_at_once(office, "/api/bookkeeping/events/purchase", PURCHASE) == {200: PEOPLE}
    with office[0].app.state.session_factory() as session:
        serials = {card.serial for card in session.query(Card)}
        assert len(serials) == session.query(JournalEntry).count() == PEOPLE


def test_one_card_is_sold_once(office):
    client, headers = office
    bought = client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers).json()
    sale = {
        "entry_date": "2026-12-15",
        "reference": "TEST direct",
        "cards": [{"card_id": bought["cards"][0]["id"], "price_cents": 4000}],
        "payment_method": "paypal",
        "buyer_state": "MI",
    }
    assert all_at_once(office, "/api/bookkeeping/events/direct-sale", sale) == {200: 1, 400: PEOPLE - 1}


def test_a_save_that_waited_too_long_says_so(office):
    client, headers = office
    engine = client.app.state.session_factory.kw["bind"]
    event.listen(engine, "checkout", lambda connection, *_: connection.execute("PRAGMA busy_timeout=50"))
    with engine.connect() as import_under_way:
        import_under_way.execute(text("BEGIN IMMEDIATE"))
        busy = client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
        assert busy.status_code == 503 and "Try again" in busy.json()["detail"]
        assert client.get("/api/inventory/cards", headers=headers).status_code == 200  # looking never waits
    assert client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers).status_code == 200


def test_the_routes_that_save_in_their_own_time_exist():
    paths = {path for method, path in ROUTE_PERMISSIONS if method != deps.ONLY_READS}
    for start in deps.SAVES_IN_ITS_OWN_TIME:
        assert any(path.startswith(start) for path in paths), start
