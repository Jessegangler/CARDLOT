"""Performance > Fees and expenses: avoidable costs and lessons learned."""

from datetime import date

import pytest
from conftest import get_user, sign_in

from cardlot.errors import BookkeepingError, NotFound
from cardlot.models import Card, CardStatus, ExpenseNoteKind
from cardlot.services.avoidable_costs import add_note, avoidable_costs, delete_note, notes

COSTS = "/api/performance/avoidable-costs"
NOTES = "/api/performance/expense-notes"


def _sold(serial: str, price: int, net: int | None) -> Card:
    return Card(
        serial=serial,
        description=f"TEST {serial}",
        status=CardStatus.SOLD,
        sheet_sold_date=date(2026, 12, 1),
        sheet_sold_price_cents=price,
        sheet_sold_net_cents=net,
    )


def test_lists_lost_cards_and_sales_the_fees_ate(session):
    lost = Card(
        serial="TEST-1",
        description="TEST lost card",
        status=CardStatus.LOST,
        cost_cents=700,
        purchase_fees_cents=50,
        sheet_sold_date=date(2026, 12, 5),
        notes="lost in mail",
    )
    undated = Card(serial="TEST-2", description="TEST undated", status=CardStatus.LOST, cost_cents=100)
    ordinary, half, high = _sold("TEST-3", 1000, 850), _sold("TEST-4", 1000, 500), _sold("TEST-5", 600, 190)
    session.add_all([undated, ordinary, half, high, lost, _sold("TEST-6", 1000, None)])
    session.flush()

    found = [(cost.description, cost.kind, cost.amount_cents, cost.note) for cost in avoidable_costs(session)]
    assert found == [
        ("TEST lost card", "lost_card", 750, "lost in mail"),
        ("TEST TEST-5", "high_fees", 410, ""),
        ("TEST undated", "lost_card", 100, ""),
    ]


def test_an_empty_note_is_refused(session):
    with pytest.raises(BookkeepingError):
        add_note(session, get_user(session, "test-partner"), ExpenseNoteKind.LESSON, "   ")
    assert notes(session) == []


def test_partners_share_notes_and_the_accountant_only_reads(client):
    approver, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    lesson = {"kind": "lesson", "text": " TEST thin envelopes "}
    note_id = client.post(NOTES, json=lesson, headers=approver).json()["id"]
    assert client.post(NOTES, json=lesson, headers=accountant).status_code == 403
    assert client.delete(f"{NOTES}/{note_id}", headers=accountant).status_code == 403

    expected = [
        {"id": note_id, "kind": "lesson", "text": "TEST thin envelopes", "amount_cents": None, "about_id": None}
    ]
    assert client.get(COSTS, headers=accountant).json() == {"costs": [], "notes": expected}

    assert client.delete(f"{NOTES}/{note_id}", headers=approver).status_code == 200
    assert client.delete(f"{NOTES}/{note_id}", headers=approver).status_code == 404


def test_a_lesson_outlives_the_cost_it_answers(session):
    partner = get_user(session, "test-partner")
    cost = add_note(session, partner, ExpenseNoteKind.COST, "TEST cost", 500)
    lesson = add_note(session, partner, ExpenseNoteKind.LESSON, "TEST lesson", about_id=cost.id)
    delete_note(session, partner, cost.id)
    session.refresh(lesson)
    assert [(note.text, note.about_id) for note in notes(session)] == [("TEST lesson", None)]
    with pytest.raises(NotFound):
        add_note(session, partner, ExpenseNoteKind.LESSON, "TEST late", about_id=cost.id)
