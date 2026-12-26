"""Who has a board on Home, and under which id their notes and to-dos are saved (#439). Made-up names."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import delete

from cardlot.models import Owner, OwnerShare, Role
from cardlot.services import team
from cardlot.services.auth import create_user


def add_login(client, username, name="", role=Role.PARTNER):
    with client.app.state.session_factory() as session:
        create_user(session, username, TEST_PASSWORD, role, display_name=name)
        session.commit()


def names(client, headers):
    return [(each["id"], each["name"]) for each in client.get("/api/team", headers=headers).json()["members"]]


@pytest.fixture
def no_owners(client):
    """The test books start with owners. Without them the boards follow the logins alone."""
    with client.app.state.session_factory() as session:
        session.execute(delete(OwnerShare))
        session.execute(delete(Owner))
        session.commit()


def test_everyone_who_may_change_todos_has_a_board(client, no_owners):
    headers = sign_in(client, "test-approver")
    assert names(client, headers) == [("Test-approver", "Test-approver")]  # not the accountant, who only reads
    for number in range(11):
        add_login(client, f"test-{number}", "Sam Test")
    found = client.get("/api/team", headers=headers).json()["members"]
    assert len({each["id"] for each in found}) == len({each["color"] for each in found}) == 12
    assert found[1]["name"] == "Sam Test (Test-0)"  # so you can tell them apart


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
        "Sam Test (Sam-one) left you a sticky note"
    ]
    # Saved under a name that two people have: nobody's in particular, and never the first one's.
    unclear = client.post("/api/notes", json={"to_name": "Sam", "text": "TEST"}, headers=two).json()
    assert client.delete(f"/api/notes/{unclear['id']}", headers=one).status_code == 403


def test_you_pick_your_own_color_and_not_someone_elses(client, no_owners):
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


def test_picking_a_color_leaves_the_others_theirs(client, no_owners):
    for number in range(3):
        add_login(client, f"test-{number}")
    headers = sign_in(client, "test-approver")
    before = [each["color"] for each in client.get("/api/team", headers=headers).json()["members"]]
    after = client.put("/api/team/Test-approver/color", json={"color": before[2]}, headers=headers).json()["members"]
    assert [each["color"] for each in after] == [before[2], before[1], before[0], before[3]]


def test_someone_switched_off_is_never_suggested_and_drops_out_once_nothing_is_open(client, no_owners):
    add_login(client, "sam-one", "Sam Test")
    add_login(client, "sam-two", "Sam Test")
    headers = sign_in(client, "test-approver")
    todo = {"owner": "Sam-two", "text": "TEST"}
    todo_id = client.post("/api/tasks", json=todo, headers=headers).json()["id"]
    client.post("/api/notes", json={"to_name": "Sam-two", "text": "TEST"}, headers=headers)
    people = client.get("/api/people", headers=headers).json()["people"]
    left = next(each["id"] for each in people if each["username"] == "sam-two")
    assert client.post(f"/api/people/{left}/switch-off", json={}, headers=headers).status_code == 200

    def active():
        members = client.get("/api/team", headers=headers).json()["members"]
        return {each["id"]: each["active"] for each in members}

    assert active() == {"Test-approver": True, "Sam-one": True, "Sam-two": False}
    client.patch(f"/api/tasks/{todo_id}", json={"done": True}, headers=headers)
    assert active() == {"Test-approver": True, "Sam-one": True}


def test_the_owners_come_first_also_without_a_login(client):
    headers = sign_in(client, "test-approver")
    add_login(client, "jaren", "Test Name")
    found = client.get("/api/team", headers=headers).json()["members"]
    assert [each["name"] for each in found] == ["Jesse", "Lucas", "Jaren", "Test-approver"]
    assert [each["color"] for each in found] == list(team.COLORS[:4])
    assert all(each["active"] for each in found)


def switch_off(client, headers, username, todos_to=None):
    people = {each["username"]: each["id"] for each in client.get("/api/people", headers=headers).json()["people"]}
    body = {"todos_to": people[todos_to]} if todos_to else {}
    done = client.post(f"/api/people/{people[username]}/switch-off", json=body, headers=headers)
    assert done.status_code == 200


def test_an_owner_without_a_login_is_not_taken_for_a_login_with_the_same_first_name(client):
    add_login(client, "jsmith", "Jesse Smith")
    client.app.state.sign_in_required = True
    approver, other = sign_in(client, "test-approver"), sign_in(client, "jsmith")
    note = client.post("/api/notes", json={"to_name": "Jesse", "text": "TEST"}, headers=approver).json()
    assert client.get("/api/notifications", headers=other).json() == []
    assert client.delete(f"/api/notes/{note['id']}", headers=other).status_code == 403
    client.post("/api/tasks", json={"owner": "Jesse", "text": "TEST"}, headers=approver)
    switch_off(client, approver, "jsmith", todos_to="test-approver")
    assert [each["owner"] for each in client.get("/api/tasks", headers=approver).json()] == ["Jesse"]


def test_an_owner_keeps_their_board_when_a_login_not_linked_to_them_is_switched_off(client):
    add_login(client, "lucas", "Test Name")
    headers = sign_in(client, "test-approver")
    switch_off(client, headers, "lucas")
    found = {each["id"]: each["active"] for each in client.get("/api/team", headers=headers).json()["members"]}
    assert found["Lucas"] is True
