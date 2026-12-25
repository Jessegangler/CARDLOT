"""Who has a board on Home, and under which id their notes and to-dos are saved (#439). Made-up names."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine
from cardlot.models import BoardPerson, BusinessProfile, Role, User
from cardlot.services import team
from cardlot.services.auth import create_user


def add_login(client, username, name="", role=Role.PARTNER):
    with client.app.state.session_factory() as session:
        create_user(session, username, TEST_PASSWORD, role, display_name=name)
        session.commit()


def names(client, headers):
    return [(each["id"], each["name"]) for each in client.get("/api/team", headers=headers).json()["members"]]


def test_everyone_who_may_change_todos_has_a_board(client):
    headers = sign_in(client, "test-approver")
    assert names(client, headers) == [("Test-approver", "Test-approver")]  # not the accountant, who only reads
    for number in range(11):
        add_login(client, f"test-{number}", "Sam Test")
    found = client.get("/api/team", headers=headers).json()["members"]
    assert len({each["id"] for each in found}) == len({each["color"] for each in found}) == 12
    assert found[1]["name"] == found[2]["name"] == "Sam Test"


def test_open_todos_stay_in_sight_when_their_owner_gets_no_board(client):
    headers = sign_in(client, "test-approver")
    todo = {"owner": "Test-accountant", "text": "TEST"}
    todo_id = client.post("/api/tasks", json=todo, headers=headers).json()["id"]
    assert "Test-accountant" in dict(names(client, headers))
    client.patch(f"/api/tasks/{todo_id}", json={"done": True}, headers=headers)
    assert "Test-accountant" not in dict(names(client, headers))


def test_a_note_goes_to_the_right_one_of_two_people_with_the_same_name(client):
    add_login(client, "sam-one", "Sam Test")
    add_login(client, "sam-two", "Sam Test")
    client.app.state.sign_in_required = True
    one, two = sign_in(client, "sam-one"), sign_in(client, "sam-two")
    note = client.post("/api/notes", json={"to_name": "Sam-two", "text": "TEST"}, headers=one).json()
    assert note["from_name"] == "Sam-one"
    assert client.delete(f"/api/notes/{note['id']}", headers=one).status_code == 403
    assert [each["title"] for each in client.get("/api/notifications", headers=two).json()] == [
        "Sam Test left you a sticky note"
    ]
    # Saved under a name that two people have: nobody's in particular, and never the first one's.
    unclear = client.post("/api/notes", json={"to_name": "Sam", "text": "TEST"}, headers=two).json()
    assert client.delete(f"/api/notes/{unclear['id']}", headers=one).status_code == 403


def test_you_pick_your_own_color_and_not_someone_elses(client):
    add_login(client, "test-partner")
    approver, partner = sign_in(client, "test-approver"), sign_in(client, "test-partner")

    def pick(person, color, headers):
        return client.put(f"/api/team/{person}/color", json={"color": color}, headers=headers)

    color = team.COLORS[5]
    assert pick("Test-partner", color, partner).json()["members"][1]["color"] == color
    assert pick("Test-approver", color, partner).status_code == 403
    assert pick("Test-partner", team.COLORS[6], approver).status_code == 200
    assert pick("Test-partner", "red", partner).status_code == 400
    assert pick("Nobody", color, approver).status_code == 404


def test_picking_a_color_leaves_the_others_theirs(client):
    for number in range(3):
        add_login(client, f"test-{number}")
    headers = sign_in(client, "test-approver")
    before = [each["color"] for each in client.get("/api/team", headers=headers).json()["members"]]
    after = client.put("/api/team/Test-approver/color", json={"color": before[2]}, headers=headers).json()["members"]
    assert [each["color"] for each in after] == [before[2], before[1], before[0], before[3]]


@pytest.mark.parametrize(("legal_name", "boards"), [("JLJCARDLOT LLC", 3), ("Test Cards LLC", 1)])
def test_only_our_own_books_keep_the_three_boards_from_before(tmp_path, legal_name, boards):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    with Session(engine) as session:
        session.add(BusinessProfile(id=1, legal_name=legal_name))
        session.add(User(username="cardlot", display_name="CARDLOT", role=Role.APPROVER))  # while sign-in is off
        session.commit()
    BoardPerson.__table__.drop(engine)

    init_db(engine)
    init_db(engine)  # only once

    with Session(engine) as session:
        found = team.members(session)
        assert len(found) == boards
        assert [each.color for each in found] == list(team.COLORS[:boards])
    engine.dispose()
