"""Opening a sealed box: its cost goes to the cards that came out, to the cent, and nothing is booked (#436). Made-up
data only."""

from datetime import date

import pytest
from conftest import sign_in

from cardlot.db import session_scope
from cardlot.imports.any_sheet.statuses import read_status
from cardlot.models import Card, CardStatus, JournalEntry, SealedOpening
from cardlot.services import low_value_cards

DAY = "2026-12-05"
BOXES = {"description": "2025 TEST hobby box", "price_cents": 10001, "group_count": 2, "kind": "sealed_box"}


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def box_id(client, headers):
    """Two boxes for $100.01."""
    body = {
        "entry_date": "2026-12-01",
        "reference": "TEST boxes",
        "cards": [{**BOXES, "sport": "Hockey"}],
        "cards_total_cents": 10001,
        "payment": {"method": "bank"},
        "lot": "TEST lot 1",
        "post_now": True,
    }
    saved = client.post("/api/bookkeeping/events/purchase", json=body, headers=headers)
    assert saved.status_code == 200, saved.text
    return saved.json()["cards"][0]["id"]


def came_out(*costs):
    return [{"description": f"TEST pull {number}", "price_cents": cost} for number, cost in enumerate(costs, start=1)]


def open_box(client, headers, box_id, cards, day=DAY):
    body = {"opened_on": day, "cards": cards}
    return client.post(f"/api/inventory/cards/{box_id}/open", json=body, headers=headers)


def stock(client):
    """What the unsold cards cost, which has to be what the books say, and how many entries there are."""
    with session_scope(client.app.state.session_factory) as session:
        assert low_value_cards.compare_with_books(session, date(2026, 12, 31)).difference_cents == 0
        return low_value_cards.unsold_cost_cents(session), session.query(JournalEntry).count()


def test_the_cost_goes_to_the_cards_and_nothing_is_booked(client, headers, box_id):
    before = stock(client)
    commons = {"description": "TEST commons", "price_cents": 0, "group_count": 90}
    first = open_box(client, headers, box_id, [*came_out(4000, 1000), commons])
    assert first.status_code == 201, first.text
    box = first.json()["box"]
    assert (box["status"], box["group_count"], box["cost_cents"]) == ("hold", 1, 5001)
    assert {(card["lot"], card["purchase_date"], card["status"]) for card in first.json()["cards"]} == {
        ("TEST lot 1", "2026-12-01", "hold")
    }

    last = open_box(client, headers, box_id, came_out(5001)).json()["box"]
    assert (last["status"], last["cost_cents"]) == ("opened", 0)
    assert stock(client) == before
    assert open_box(client, headers, box_id, came_out(1)).status_code == 400


def test_the_costs_must_add_up_and_a_reason_is_given(client, headers, box_id):
    def why(*args, **more):
        refused = open_box(client, headers, box_id, *args, **more)
        assert refused.status_code == 400
        return refused.json()["detail"]

    assert "Share out exactly that" in why(came_out(4999))
    assert "Add the cards" in why([])
    assert "negative" in why(came_out(5001, -1))
    assert "bought on" in why(came_out(5000), day="2026-11-30")
    with session_scope(client.app.state.session_factory) as session:
        session.get(Card, box_id).status = CardStatus.LISTED
    assert "End its listing first" in why(came_out(5000))
    with session_scope(client.app.state.session_factory) as session:
        card = session.get(Card, box_id)
        card.status, card.kind = CardStatus.HOLD, "sports"
    assert "isn't a sealed box" in why(came_out(5000))


def test_an_opening_can_be_undone_until_a_card_is_used(client, headers, box_id):
    before = stock(client)
    open_box(client, headers, box_id, came_out(5000))
    open_box(client, headers, box_id, came_out(2000, 3001))
    [last, first] = client.get(f"/api/inventory/cards/{box_id}/openings", headers=headers).json()
    assert (last["cards"], last["cost_cents"], last["why_not"]) == (2, 5001, "")

    with session_scope(client.app.state.session_factory) as session:
        session.query(Card).filter_by(description="TEST pull 1", cost_cents=5000).one().notes = "TEST changed"
    refused = client.delete(f"/api/inventory/openings/{first['id']}", headers=headers)
    assert refused.status_code == 400 and "used since" in refused.json()["detail"]

    back = client.delete(f"/api/inventory/openings/{last['id']}", headers=headers)
    assert back.status_code == 200, back.text
    assert (back.json()["status"], back.json()["group_count"], back.json()["cost_cents"]) == ("hold", 1, 5001)
    assert client.delete(f"/api/inventory/openings/{last['id']}", headers=headers).status_code == 404
    assert stock(client) == before
    with session_scope(client.app.state.session_factory) as session:
        assert (session.query(Card).count(), session.query(SealedOpening).count()) == (2, 1)


def test_the_purchase_of_an_opened_box_cannot_be_taken_back(client, headers, box_id):
    open_box(client, headers, box_id, came_out(5000))
    with session_scope(client.app.state.session_factory) as session:
        entry_id = session.query(JournalEntry.id).filter_by(reference="TEST boxes").scalar()
    url = f"/api/bookkeeping/entries/{entry_id}/reverse"
    refused = client.post(url, json={"reversal_date": DAY}, headers=headers)
    assert refused.status_code == 400 and "can't be taken out again" in refused.json()["detail"]


@pytest.mark.parametrize(
    "words",
    ["Not opened", "never opened", "Not opened yet", "not yet opened", "un-opened", "Unopened", "hasn't been opened",
     "to be opened", "not ripped", "unripped"],
)  # fmt: skip
def test_a_box_that_was_not_opened_is_in_stock(words):
    assert read_status(words) == CardStatus.HOLD


@pytest.mark.parametrize("words", ["Opened", "ripped", "opened on stream"])
def test_a_box_that_was_opened_is_not_in_stock(words):
    assert read_status(words) == CardStatus.OPENED
