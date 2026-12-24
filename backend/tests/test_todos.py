"""Home's to-dos and sticky notes on the server (#149). Made-up names and text only."""

from datetime import UTC, date, datetime, timedelta

import pytest
from conftest import TEST_PASSWORD, sign_in

from cardlot.models import Role, Todo
from cardlot.services.auth import create_user


@pytest.fixture
def headers(client):
    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    client.app.state.sign_in_required = False  # one login for everyone; test_todo_bell.py covers sign-in on
    return sign_in(client, "test-approver")


def test_a_todo_made_by_one_partner_shows_for_another(client, headers):
    made = client.post(
        "/api/tasks", json={"owner": "Test Partner", "text": " Ship TEST order ", "due": "2026-12-30"}, headers=headers
    )
    assert made.status_code == 201, made.text
    assert (made.json()["owner"], made.json()["text"], made.json()["due"]) == (
        "Test Partner",
        "Ship TEST order",
        "2026-12-30",
    )
    other = sign_in(client, "test-partner")
    [seen] = client.get("/api/tasks", headers=other).json()
    assert seen["id"] == made.json()["id"]


def test_a_todo_can_change_be_done_and_be_deleted(client, headers):
    todo_id = client.post("/api/tasks", json={"owner": "Test A", "text": "TEST"}, headers=headers).json()["id"]
    changed = client.patch(
        f"/api/tasks/{todo_id}", json={"text": "TEST two", "owner": "Test B", "due": "2026-12-01"}, headers=headers
    ).json()
    assert (changed["text"], changed["owner"], changed["due"]) == ("TEST two", "Test B", "2026-12-01")
    done = client.patch(f"/api/tasks/{todo_id}", json={"done": True}, headers=headers).json()
    assert done["done_at"]
    assert client.patch(f"/api/tasks/{todo_id}", json={"done": False}, headers=headers).json()["done_at"] is None
    assert client.patch(f"/api/tasks/{todo_id}", json={"colour": "red"}, headers=headers).status_code == 422
    assert client.delete(f"/api/tasks/{todo_id}", headers=headers).json() == {"deleted": True}
    assert client.get("/api/tasks", headers=headers).json() == []
    assert client.patch(f"/api/tasks/{todo_id}", json={"done": True}, headers=headers).status_code == 404
    with client.app.state.session_factory() as session:
        assert session.get(Todo, todo_id).deleted_at is not None  # kept for History and the scoreboard


def test_sticky_notes_are_kept_moved_and_thrown_away(client, headers):
    body = {"to_name": "Test B", "from_name": "Test A", "text": "Call TEST vendor", "x": 40, "y": 50, "rot": 2}
    note = client.post("/api/notes", json=body, headers=headers).json()
    assert {key: note[key] for key in body} == body
    moved = client.patch(f"/api/notes/{note['id']}", json={"x": 120, "y": 80, "rot": -3}, headers=headers).json()
    assert (moved["x"], moved["y"], moved["rot"]) == (120, 80, -3)
    assert client.patch(f"/api/notes/{note['id']}", json={"x": 99999}, headers=headers).status_code == 400
    assert client.get("/api/notes", headers=sign_in(client, "test-partner")).json()[0]["text"] == "Call TEST vendor"
    assert client.delete(f"/api/notes/{note['id']}", headers=headers).json() == {"deleted": True}
    assert client.get("/api/notes", headers=headers).json() == []
    assert client.post("/api/notes", json={**body, "to_name": " "}, headers=headers).status_code == 400


def test_the_scoreboard_counts_early_on_time_late_and_missed(client, headers):
    today = date.today()
    due = today - timedelta(days=3)
    month = due.strftime("%Y-%m")
    rows = [("early", due - timedelta(days=1)), ("on time", due), ("late", due + timedelta(days=1)), ("missed", None)]
    with client.app.state.session_factory() as session:
        for text, done in rows:
            done_at = datetime(done.year, done.month, done.day, 12, tzinfo=UTC) if done else None
            session.add(Todo(owner="Test A", text=text, due=due, done_at=done_at))
        session.add(Todo(owner="Test B", text="gone", due=due, deleted_at=datetime.now(UTC)))
        session.commit()
    board = client.get(f"/api/tasks/scoreboard?month={month}", headers=headers).json()
    assert board == [{"owner": "Test A", "early": 1, "on_time": 1, "late": 1, "missed": 1}]
    assert client.get("/api/tasks/scoreboard?month=December", headers=headers).status_code == 400


def test_a_todo_done_in_the_evening_of_its_due_day_is_on_time(client, headers):
    with client.app.state.session_factory() as session:
        done_at = datetime(2026, 12, 11, 2, 0, tzinfo=UTC)  # 9 PM on December 10 in Michigan
        session.add(Todo(owner="Test A", text="TEST", due=date(2026, 12, 10), done_at=done_at))
        session.commit()
    [score] = client.get("/api/tasks/scoreboard?month=2026-12", headers=headers).json()
    assert (score["on_time"], score["late"]) == (1, 0)


def test_the_accountant_only_reads_and_strangers_see_nothing(client, headers):
    accountant = sign_in(client, "test-accountant")
    assert client.get("/api/tasks", headers=accountant).status_code == 200
    assert client.post("/api/tasks", json={"owner": "Test A"}, headers=accountant).status_code == 403
    assert client.post("/api/notes", json={"to_name": "Test A"}, headers=accountant).status_code == 403
    for path in ("/api/tasks", "/api/notes", "/api/tasks/scoreboard?month=2026-12"):
        assert client.get(path).status_code == 401


def test_note_subjects_are_the_shops_own_list(client, headers):
    """#515: add, rename, reorder and archive; a note keeps an archived subject, also when handed on."""

    def add(name):
        return client.post("/api/note-subjects", json={"name": name}, headers=headers)

    shipping = add(" TEST  Shipping ").json()
    assert (shipping["name"], shipping["archived"]) == ("TEST Shipping", False)
    show = add("TEST show prep").json()
    assert add("test shipping").status_code == 400
    client.put("/api/note-subjects/order", json={"ids": [show["id"], shipping["id"]]}, headers=headers)
    assert [each["id"] for each in client.get("/api/note-subjects", headers=headers).json()] == [
        show["id"],
        shipping["id"],
    ]

    body = {"to_name": "Test B", "from_name": "Test A", "text": "TEST label", "subject_id": shipping["id"]}
    note = client.post("/api/notes", json=body, headers=headers).json()
    assert note["subject_id"] == shipping["id"]
    other = client.post("/api/notes", json={"to_name": "Test A", "text": "TEST"}, headers=headers).json()
    assert other["subject_id"] is None

    archived = client.patch(f"/api/note-subjects/{shipping['id']}", json={"archived": True}, headers=headers)
    assert archived.json()["archived"] is True
    assert client.post("/api/notes", json=body, headers=headers).status_code == 400
    picked = client.patch(f"/api/notes/{other['id']}", json={"subject_id": shipping["id"]}, headers=headers)
    assert picked.status_code == 400
    handed = client.post("/api/notes", json={**body, "to_name": "Test C", "handed_from": note["id"]}, headers=headers)
    assert handed.json()["subject_id"] == shipping["id"]

    cleared = client.patch(f"/api/notes/{note['id']}", json={"subject_id": None}, headers=headers)
    assert cleared.json()["subject_id"] is None
    partner = sign_in(client, "test-partner")
    assert client.post("/api/note-subjects", json={"name": "TEST mine"}, headers=partner).status_code == 403
