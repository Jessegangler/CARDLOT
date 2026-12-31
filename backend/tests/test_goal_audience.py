"""Who sees each goal (#516): a goal that isn't for someone's role never reaches them, not even through History."""

from conftest import sign_in

from cardlot.models import BusinessRole, Role, User
from cardlot.services import roles

GOALS = "/api/performance/goals"
AUDIENCES = f"{GOALS}/audiences"


def test_a_goal_for_other_roles_is_not_sent_anywhere(client):
    owner, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    client.put(GOALS, json={"sales": 150000, "profit": 77700}, headers=owner)
    client.put(GOALS, params={"period": "year"}, json={"profit": 88800}, headers=owner)

    def seen_by(headers, period="month"):
        now = client.get(GOALS, params={"period": period}, headers=headers).json()
        past = client.get(f"{GOALS}/history", params={"period": period}, headers=headers).json()
        return now["sales"], now["profit"], sorted(row["target"] for row in past)

    def lines_with(target, headers):
        found = client.get("/api/audit-log", params={"q": target}, headers=headers).json()
        return found["total"], len(found["events"])

    assert seen_by(accountant) == seen_by(owner) == (150000, 77700, [77700, 150000])
    assert lines_with("77700", accountant) == (1, 1)

    answer = client.put(AUDIENCES, json={"metric": "profit", "roles": []}, headers=owner)
    assert answer.json() == {"roles": [{"key": "accountant", "own_name": None}], "audiences": {"profit": []}}
    assert seen_by(accountant) == (150000, None, [150000])
    assert seen_by(owner) == (150000, 77700, [77700, 150000])
    assert lines_with("77700", accountant) == (0, 0)
    assert lines_with("77700", owner) == (1, 1)
    # Everything else in History is still there, and so is the yearly goal: each period has its own.
    assert lines_with("150000", accountant) == lines_with("88800", accountant) == (1, 1)
    assert client.get("/api/audit-log", params={"q": "signed in"}, headers=accountant).json()["total"]
    assert seen_by(accountant, "year") == (None, 88800, [88800])

    # "See as" shows the owner what the accountant sees.
    with client.app.state.session_factory() as session:
        accountant_id = session.query(User).filter(User.username == "test-accountant").one().id
    assert client.post(f"/api/users/{accountant_id}/see-as", headers=owner).status_code == 200
    assert seen_by(owner) == (150000, None, [150000])
    client.delete("/api/auth/see-as", headers=owner)

    client.put(AUDIENCES, json={"metric": "profit", "roles": ["accountant"]}, headers=owner)
    assert seen_by(accountant)[1] == 77700
    client.put(AUDIENCES, json={"metric": "profit", "roles": None}, headers=owner)
    assert client.get(AUDIENCES, headers=owner).json()["audiences"] == {}


def test_only_who_may_change_goals_chooses_and_only_a_role_that_exists(client):
    owner, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    body = {"metric": "sales", "roles": []}
    assert client.put(AUDIENCES, json=body, headers=accountant).status_code == 403
    client.put(AUDIENCES, json=body, headers=owner)
    assert client.get(AUDIENCES, headers=accountant).json() == {"roles": [], "audiences": {}}
    assert client.put(AUDIENCES, json=body | {"roles": ["99"]}, headers=owner).status_code == 404


def test_a_new_role_does_not_get_the_goals_of_a_deleted_one(client):
    owner = sign_in(client, "test-approver")
    with client.app.state.session_factory() as session:
        approver = session.query(User).filter(User.username == "test-approver").one()
        permissions = ["own", "see_cards", "see_cost"]
        role = BusinessRole(name="TEST buyer", started_from=Role.HELPER, permissions=permissions)
        session.add(role)
        session.commit()
        key = str(role.id)
        body = {"metric": "sales", "roles": [key]}
        assert {"key": key, "own_name": "TEST buyer"} in client.put(AUDIENCES, json=body, headers=owner).json()["roles"]
        session.expire_all()
        roles.delete_role(session, approver, role.id)
        session.commit()
        assert client.get(AUDIENCES, headers=owner).json()["audiences"] == {"sales": []}
