"""The At grader page: submissions, taking cards in again, undo and Sabo's notices (#219). Every card is made up."""

from datetime import date, timedelta

import pytest
from conftest import sign_in
from sqlalchemy import func, select

from cardlot.db import session_scope
from cardlot.models import Card, CardStatus, JournalEntry, Notification
from cardlot.services import sabo_watches

URL = "/api/inventory/grading"
EVENTS = "/api/bookkeeping/events"
SENT = date(2026, 12, 1)


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def bought(client, headers, *titles):
    purchase = {
        "entry_date": "2026-11-01",
        "reference": "TEST stock",
        "cards": [{"description": title, "price_cents": 1000} for title in titles],
        "cards_total_cents": 1000 * len(titles),
        "payment": {"method": "bank"},
    }
    cards = client.post(f"{EVENTS}/purchase", json=purchase, headers=headers).json()["cards"]
    return [card["id"] for card in cards]


def send(client, headers, card_ids, **changes):
    body = {
        "entry_date": str(SENT),
        "reference": "Grading: PSA",
        "card_ids": card_ids,
        "fee_per_card_cents": 2500,
        "shipping_and_insurance_cents": 1001,
        "payment": {"method": "bank"},
        "grader": "PSA",
        "expected_return": "2027-01-15",
        "post_now": True,
    }
    response = client.post(f"{EVENTS}/grading", json=body | changes, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["entry"]


def page(client, headers):
    return client.get(URL, headers=headers).json()


def receive(client, headers, cards, day="2026-12-20"):
    return client.post(f"{URL}/received", json={"returned_date": day, "cards": cards}, headers=headers)


def test_a_submission_shows_until_its_cards_are_back_with_their_grades(client, headers):
    first, second = bought(client, headers, "TEST A", "TEST B")
    entry = send(client, headers, [first, second])
    [submission] = page(client, headers)["submissions"]
    assert (submission["grader"], submission["sent_date"], submission["expected_return"]) == (
        "PSA",
        "2026-12-01",
        "2027-01-15",
    )
    assert [card["added_cents"] for card in submission["cards"]] == [3001, 3000]
    assert submission["entry"]["id"] == entry["id"]
    summary = client.get("/api/inventory/summary", headers=headers).json()
    assert summary["next_grading_return"] == {"grader": "PSA", "expected_return": "2027-01-15", "cards": 2}

    with client.app.state.session_factory() as session:
        entries = session.scalar(select(func.count()).select_from(JournalEntry))
    [card] = receive(client, headers, [{"card_id": first, "grade": "10", "cert_number": "TEST123"}]).json()
    assert [card[key] for key in ("status", "grader", "grade", "cert_number", "cost_cents")] == [
        "hold",
        "PSA",
        "10",
        "TEST123",
        4001,
    ]
    [submission] = page(client, headers)["submissions"]
    assert ([card["id"] for card in submission["cards"]], submission["returned"]) == ([second], 1)

    assert receive(client, headers, [{"card_id": second}]).status_code == 200
    assert page(client, headers) == {"submissions": [], "without_details": []}
    with client.app.state.session_factory() as session:
        assert session.scalar(select(func.count()).select_from(JournalEntry)) == entries  # coming back books nothing


def test_receiving_is_all_the_cards_or_none(client, headers):
    first, second = bought(client, headers, "TEST A", "TEST B")
    send(client, headers, [first])
    assert receive(client, headers, [{"card_id": first, "grade": "9"}, {"card_id": second}]).status_code == 400
    assert receive(client, headers, [{"card_id": first}], day="2026-11-30").status_code == 400
    assert receive(client, headers, [{"card_id": first}, {"card_id": first}]).status_code == 400
    with client.app.state.session_factory() as session:
        card = session.get(Card, first)
        assert (card.status, card.grade) == (CardStatus.AT_GRADER, "")


def test_a_card_can_go_to_the_grader_a_second_time(client, headers):
    [card] = bought(client, headers, "TEST A")
    send(client, headers, [card])
    receive(client, headers, [{"card_id": card, "grade": "8"}])
    send(client, headers, [card], entry_date="2026-12-21", grader="SGC", expected_return=None)
    assert [each["grader"] for each in page(client, headers)["submissions"]] == ["SGC"]
    [back] = receive(client, headers, [{"card_id": card, "grade": "9"}], day="2026-12-22").json()
    assert (back["grader"], back["grade"]) == ("SGC", "9")


def test_cards_sent_without_details_can_be_filled_in(client, headers):
    first, second, other = bought(client, headers, "TEST A", "TEST B", "TEST C")
    entry = send(client, headers, [first, second], grader="")
    send(client, headers, [other], grader="")
    groups = page(client, headers)["without_details"]
    assert [[card["id"] for card in group["cards"]] for group in groups] == [[first, second], [other]]
    assert groups[0]["entry"]["id"] == entry["id"] and groups[0]["entry"]["reference"] == "Grading: PSA"

    details = {"grader": "SGC", "sent_date": "2026-12-01", "expected_return": None}
    together = client.post(URL, json=details | {"card_ids": [first, other]}, headers=headers)
    assert together.status_code == 400
    saved = client.post(URL, json=details | {"card_ids": [first, second]}, headers=headers).json()
    assert [card["added_cents"] for card in saved["cards"]] == [3001, 3000]
    assert len(page(client, headers)["without_details"]) == 1

    changed = client.put(f"{URL}/{saved['id']}", json=details | {"expected_return": "2027-02-01"}, headers=headers)
    assert changed.json()["expected_return"] == "2027-02-01"
    wrong = client.put(f"{URL}/{saved['id']}", json=details | {"expected_return": "2026-11-01"}, headers=headers)
    assert wrong.status_code == 400
    assert client.put(f"{URL}/999", json=details, headers=headers).status_code == 404


@pytest.mark.parametrize("posted", [True, False])
def test_undoing_the_entry_takes_the_submission_away(client, headers, posted):
    [card] = bought(client, headers, "TEST A")
    entry = send(client, headers, [card], post_now=posted)
    path = f"/api/bookkeeping/entries/{entry['id']}"
    if posted:
        undone = client.post(f"{path}/reverse", json={"reversal_date": "2026-12-22"}, headers=headers)
    else:
        undone = client.delete(path, headers=headers)
    assert undone.status_code < 300, undone.text
    assert page(client, headers) == {"submissions": [], "without_details": []}
    with client.app.state.session_factory() as session:
        row = session.get(Card, card)
        assert (row.status, row.cost_cents) == (CardStatus.HOLD, 1000)


def test_a_submission_gives_one_notice_when_due_soon_and_one_when_late(client, headers):
    send(client, headers, bought(client, headers, "TEST A", "TEST B", "TEST C"))
    due = date(2027, 1, 15)

    def notices(today):
        with session_scope(client.app.state.session_factory) as session:
            sabo_watches.run_checks(session, today)
        with client.app.state.session_factory() as session:
            titles = session.scalars(select(Notification.title).order_by(Notification.id))
            return [title for title in titles if "grading" in title]

    assert notices(due - timedelta(days=8)) == []
    soon = "Sabo: 1 grading submission is due back within 7 days"
    assert notices(due - timedelta(days=7)) == [soon]
    assert notices(due) == [soon]
    late = "Sabo: 1 grading submission is past the expected return date"
    assert notices(due + timedelta(days=1)) == [soon, late]
    assert notices(due + timedelta(days=2)) == [soon, late]
