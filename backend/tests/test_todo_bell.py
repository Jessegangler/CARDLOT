"""The bell for Home's sticky notes and to-dos (#149): a note for you, and a to-do gone overdue. Made-up names."""

from datetime import date

import pytest
from conftest import TEST_PASSWORD, sign_in

from cardlot.models import Role
from cardlot.services import todos
from cardlot.services.auth import create_user


@pytest.fixture
def headers(client):
    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER, display_name="Testy Partner")
        session.commit()
    client.app.state.sign_in_required = False  # one login for everyone, as while testing; one test turns it on
    return sign_in(client, "test-approver")


def bell(client, headers):
    return [(n["title"], n["kind"]) for n in client.get("/api/notifications", headers=headers).json()]


def test_a_sticky_note_rings_only_the_partner_it_is_for(client, headers):
    note = {"to_name": "Testy", "from_name": "Test A", "text": "Call the TEST buyer", "x": 30, "y": 24, "rot": 0}
    assert client.post("/api/notes", json=note, headers=headers).status_code == 201
    other = sign_in(client, "test-partner")
    assert bell(client, other) == [("Test A left you a sticky note", "sticky_note")]
    assert bell(client, headers) == []


def test_a_note_for_nobody_known_rings_no_one(client, headers):
    note = {"to_name": "Nobody", "from_name": "Test A", "text": "TEST", "x": 30, "y": 24, "rot": 0}
    client.post("/api/notes", json=note, headers=headers)
    assert bell(client, sign_in(client, "test-partner")) == []


def test_an_overdue_todo_rings_everyone_once_and_again_after_a_new_due_day(client, headers):
    todo = {"owner": "Testy", "text": "Ship TEST order", "due": "2026-12-20"}
    todo_id = client.post("/api/tasks", json=todo, headers=headers).json()["id"]
    done_one = client.post("/api/tasks", json={**todo, "text": "TEST done"}, headers=headers).json()["id"]
    client.patch(f"/api/tasks/{done_one}", json={"done": True}, headers=headers)
    with client.app.state.session_factory() as session:
        assert todos.announce_overdue(session, date(2026, 12, 20)) == 0  # due today is not late yet
        assert todos.announce_overdue(session, date(2026, 12, 21)) == 1
        assert todos.announce_overdue(session, date(2026, 12, 22)) == 0
        session.commit()
    expected = [("Testy's to-do is overdue: Ship TEST order", "todo_overdue")]
    assert bell(client, headers) == bell(client, sign_in(client, "test-partner")) == expected
    client.patch(f"/api/tasks/{todo_id}", json={"due": "2026-12-23"}, headers=headers)
    with client.app.state.session_factory() as session:
        assert todos.announce_overdue(session, date(2026, 12, 24)) == 1


def test_with_sign_in_only_the_partner_a_note_is_for_uses_it(client, headers):
    client.app.state.sign_in_required = True
    note = {"to_name": "Testy", "from_name": "Someone Else", "text": "TEST", "x": 30, "y": 24, "rot": 0}
    made = client.post("/api/notes", json=note, headers=headers).json()
    assert made["from_name"] == "Test-approver"  # the signed-in partner's id, whatever the request said
    move = {"x": 99, "y": 99}
    assert client.patch(f"/api/notes/{made['id']}", json=move, headers=headers).status_code == 403
    assert client.delete(f"/api/notes/{made['id']}", headers=headers).status_code == 403
    other = sign_in(client, "test-partner")
    assert client.patch(f"/api/notes/{made['id']}", json=move, headers=other).status_code == 200
    assert client.delete(f"/api/notes/{made['id']}", headers=other).status_code == 200


def test_while_sign_in_is_off_one_login_stands_for_everyone(client, headers):
    note = {"to_name": "Testy", "from_name": "Test A", "text": "TEST", "x": 30, "y": 24, "rot": 0}
    made = client.post("/api/notes", json=note, headers=headers).json()
    assert made["from_name"] == "Test A"
    assert client.delete(f"/api/notes/{made['id']}", headers=headers).status_code == 200


def test_a_show_job_rings_only_the_account_picked_of_two_with_one_first_name(client, headers):
    with client.app.state.session_factory() as session:
        for username in ("casey-one", "casey-two"):
            create_user(session, username, TEST_PASSWORD, Role.PARTNER, display_name="Casey Test")
        session.commit()
    job = {"owner": "Casey-two", "text": "TEST cash box (TEST show)", "due": "2026-12-30", "made_for": "show job 1"}
    for _twice in range(2):
        assert client.post("/api/tasks", json=job, headers=headers).status_code == 201

    theirs = [("A card show job for you: TEST cash box (TEST show)", "show_job")]
    assert bell(client, sign_in(client, "casey-two")) == theirs
    assert bell(client, sign_in(client, "casey-one")) == bell(client, headers) == []
    assert len(client.get("/api/tasks", headers=headers).json()) == 1
