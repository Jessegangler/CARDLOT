"""Inviting people, switching them off and handing over (#581), and every way to misuse a link. Everyone is made up."""

from datetime import UTC, date, datetime

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select
from test_forgot_password import PretendMailer
from test_roles import add, give

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import AuditLog, Invitation, Role, User
from cardlot.services import auth, roles
from cardlot.services.invitations import PAGE, WORKS_FOR
from cardlot.services.password_links import new_link

PEOPLE = "/api/people"
INVITATIONS = f"{PEOPLE}/invitations"
SAM = {"name": "TEST Sam", "email": "sam@example.com", "role": "partner"}


@pytest.fixture
def approver(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def partner_id(client):
    return add(client, "test-partner", Role.PARTNER)


def invite(client, headers, **changes):
    """Answers the link's token. Without a mail service the link comes back to who sent it."""
    sent = client.post(INVITATIONS, json=SAM | changes, headers=headers)
    assert sent.status_code == 201, sent.text
    return token_in(sent)


def token_in(sent):
    return sent.json()["link"].split(PAGE)[1]


def accept(client, token, username="test-sam", password=TEST_PASSWORD):
    body = {"token": token, "username": username, "password": password}
    return client.post("/api/auth/accept-invitation", json=body)


def people(client, headers):
    listed = client.get(PEOPLE, headers=headers).json()
    return {each["username"]: each for each in listed["people"]}, listed["invitations"]


def me(client, headers):
    return client.get("/api/auth/me", headers=headers)


def switch(client, headers, user_id, to, **body):
    return client.post(f"{PEOPLE}/{user_id}/switch-{to}", json=body, headers=headers)


# Inviting


def test_an_invited_person_picks_a_login_and_gets_the_role(client, approver):
    token = invite(client, approver)
    _, [waiting] = people(client, approver)
    assert (waiting["name"], waiting["role"], waiting["works"]) == ("TEST Sam", "partner", True)
    page = client.post("/api/auth/invitation", json={"token": token}).json()
    assert (page["name"], page["email"], page["role"]) == ("TEST Sam", SAM["email"], "partner")

    # What is refused leaves the link working.
    assert accept(client, token, password="too short").status_code == 400
    assert accept(client, token, username="no spaces").status_code == 400
    assert accept(client, token, username="Test-Approver").status_code == 400
    assert accept(client, token, username=" Test-Sam ").json() == {"username": "test-sam"}

    signed_in = me(client, sign_in(client, "test-sam")).json()
    assert (signed_in["display_name"], signed_in["role"]) == ("TEST Sam", "partner")
    listed, invitations = people(client, approver)
    assert invitations == [] and listed["test-sam"]["last_sign_in_at"] is not None


def test_a_used_old_cancelled_or_made_up_link_opens_nothing(client, approver):
    def refused(token):
        looked = client.post("/api/auth/invitation", json={"token": token})
        return looked.status_code == 400 and accept(client, token, username="test-thief").status_code == 400

    used = invite(client, approver)
    assert accept(client, used).status_code == 200
    assert refused(used) and refused("made-up") and refused("")

    old = invite(client, approver, email="old@example.com")
    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(Invitation)).one().made_at -= WORKS_FOR
    assert refused(old)
    _, [waiting] = people(client, approver)
    assert waiting["works"] is False

    again = token_in(client.post(f"{INVITATIONS}/{waiting['id']}/send-again", headers=approver))
    assert refused(old)
    assert client.delete(f"{INVITATIONS}/{waiting['id']}", headers=approver).status_code == 200
    assert refused(again)
    assert "test-thief" not in people(client, approver)[0]


def test_a_link_never_opens_or_changes_someone_elses_login(client, approver):
    token = invite(client, approver)
    assert client.post("/api/auth/new-password", json={"token": token, "new_password": "x" * 20}).status_code == 400
    assert accept(client, token, username="test-accountant", password="another-password-789").status_code == 400
    assert sign_in(client, "test-accountant")  # still with the password from before

    # Meanwhile someone else saved the invited address as theirs.
    body = {"email": SAM["email"], "current_password": TEST_PASSWORD}
    assert client.put("/api/auth/email", json=body, headers=sign_in(client, "test-accountant")).status_code == 200
    assert accept(client, token).status_code == 400
    assert client.post(INVITATIONS, json=SAM, headers=approver).status_code == 400


def test_a_link_stops_when_its_sender_may_not_give_the_role_any_more(client, approver, partner_id):
    assert give(client, approver, partner_id, role="partner", added=["people"]).status_code == 200
    partner = sign_in(client, "test-partner")
    assert client.post(INVITATIONS, json=SAM | {"role": "approver"}, headers=partner).status_code == 403
    token = invite(client, partner)
    assert give(client, approver, partner_id, role="partner").status_code == 200
    assert accept(client, token).status_code == 400
    assert give(client, approver, partner_id, role="partner", added=["people"]).status_code == 200
    assert switch(client, approver, partner_id, "off").status_code == 200
    assert accept(client, token).status_code == 400

    _, [waiting] = people(client, approver)
    again = token_in(client.post(f"{INVITATIONS}/{waiting['id']}/send-again", headers=approver))
    assert accept(client, again).status_code == 200


def test_a_manager_who_may_add_people_can_invite_a_seller(client, approver):
    """A Seller asks for what a Manager may do without asking, which is less (#583)."""
    manager_id = add(client, "test-manager", Role.MANAGER)
    assert give(client, approver, manager_id, role="manager", added=["people"]).status_code == 200
    manager = sign_in(client, "test-manager")
    token = invite(client, manager, role="seller")
    _, [waiting] = people(client, manager)
    assert waiting["works"] is True
    assert accept(client, token).status_code == 200


def test_only_who_may_add_people_invites_and_never_a_role_that_cant_be_given(client, approver, partner_id, monkeypatch):
    partner = sign_in(client, "test-partner")
    assert client.post(INVITATIONS, json=SAM, headers=partner).status_code == 403
    assert client.get(PEOPLE, headers=partner).status_code == 403
    with monkeypatch.context() as patch:
        patch.setattr(roles, "FIGURES_ARE_LEFT_OUT", False)
        assert client.post(INVITATIONS, json=SAM | {"role": "seller"}, headers=approver).status_code == 400
    assert client.post(INVITATIONS, json=SAM | {"email": "a@b.c\nBcc: d@e.f"}, headers=approver).status_code == 400
    invite(client, approver)
    assert client.post(INVITATIONS, json=SAM, headers=approver).status_code == 400  # one per address


def test_a_role_in_an_invitation_cant_be_deleted(client, approver):
    body = {"name": "TEST packer", "started_from": "partner", "permissions": ["see_cost", "see_books"]}
    role = client.post("/api/roles", json=body, headers=approver).json()["id"]
    token = invite(client, approver, role=None, business_role_id=role)
    assert client.delete(f"/api/roles/{role}", headers=approver).status_code == 400
    assert accept(client, token).status_code == 200
    assert people(client, approver)[0]["test-sam"]["business_role"] == "TEST packer"


def test_the_link_goes_by_email_and_comes_back_only_when_that_fails(client, approver):
    class Working(PretendMailer):
        def send_or_log(self, to, subject, text):
            super().send_or_log(to, subject, text)
            return True

    client.app.state.mailer = mailer = Working()
    client.app.state.address = "https://cards.example.com"
    assert client.post(INVITATIONS, json=SAM, headers=approver).json()["link"] is None
    [(to, text)] = mailer.sent
    assert to == SAM["email"] and f"https://cards.example.com{PAGE}" in text
    token = text.split(PAGE)[1].split()[0]
    with client.app.state.session_factory() as session:
        assert session.scalars(select(Invitation.token_hash)).one() != token

    client.app.state.mailer = PretendMailer()  # says it could not send
    failed = client.post(INVITATIONS, json=SAM | {"email": "other@example.com"}, headers=approver)
    assert PAGE in failed.json()["link"]


# Switching off


def test_a_person_switched_off_is_out_on_the_next_click_and_can_come_back(client, approver, partner_id):
    partner = sign_in(client, "test-partner")
    with session_scope(client.app.state.session_factory) as session:
        session.get(User, partner_id).email = SAM["email"]
    assert switch(client, approver, partner_id, "off").status_code == 200

    assert me(client, partner).status_code == 401
    body = {"username": "test-partner", "password": TEST_PASSWORD}
    refused = client.post("/api/auth/sign-in", json=body)
    assert refused.status_code == 401 and "switched off" in refused.json()["detail"]
    wrong = client.post("/api/auth/sign-in", json=body | {"password": "wrong"})
    assert "switched off" not in wrong.json()["detail"]
    client.app.state.mailer = mailer = PretendMailer()
    client.post("/api/auth/forgot-password", json={"email": SAM["email"]})
    assert mailer.sent == []
    assert "switched off" in client.post(INVITATIONS, json=SAM, headers=approver).json()["detail"]
    assert people(client, approver)[0]["test-partner"]["switched_off"] is True
    assert "test-partner" not in [each["username"] for each in client.get("/api/users", headers=approver).json()]

    assert switch(client, approver, partner_id, "on").status_code == 200
    assert me(client, partner).status_code == 401  # the old session stays ended
    assert me(client, sign_in(client, "test-partner")).json()["role"] == "partner"


def test_their_open_todos_go_to_someone_else(client, approver, partner_id):
    def todo(owner, text):
        return client.post("/api/tasks", json={"owner": owner, "text": text}, headers=approver).json()["id"]

    still_open, done, other = todo("Test-partner", "TEST a"), todo("Test-partner", "TEST b"), todo("Someone", "TEST c")
    client.patch(f"/api/tasks/{done}", json={"done": True}, headers=approver)
    listed, _ = people(client, approver)
    assert listed["test-partner"]["open_todos"] == 1

    accountant = listed["test-accountant"]["id"]
    assert switch(client, approver, partner_id, "off", todos_to=partner_id).status_code == 400
    assert switch(client, approver, partner_id, "off", todos_to=accountant).status_code == 200
    owners = {each["id"]: each["owner"] for each in client.get("/api/tasks", headers=approver).json()}
    assert owners == {still_open: "Test-accountant", done: "Test-partner", other: "Someone"}


def test_a_first_name_like_someones_username_doesnt_mix_up_their_todos(client, approver):
    smith, sam = add(client, "smith", Role.PARTNER), add(client, "sam", Role.PARTNER)
    with session_scope(client.app.state.session_factory) as session:
        session.get(User, smith).display_name = "Sam Smith"
        session.get(User, sam).display_name = "Sam Jones"
    for owner in ("Smith", "Sam"):
        client.post("/api/tasks", json={"owner": owner, "text": "TEST"}, headers=approver)
    boss = me(client, approver).json()["id"]
    assert switch(client, approver, smith, "off", todos_to=boss).status_code == 200
    owners = [each["owner"] for each in client.get("/api/tasks", headers=approver).json()]
    assert owners == ["Test-approver", "Sam"]


def test_nobody_switches_off_themselves_or_someone_above_them(client, approver, partner_id):
    boss = me(client, approver).json()["id"]
    assert switch(client, approver, boss, "off").status_code == 403
    assert give(client, approver, partner_id, role="partner", added=["people"]).status_code == 200
    add(client, "test-second-approver", Role.APPROVER)  # so it isn't about the last one
    partner = sign_in(client, "test-partner")
    assert switch(client, partner, boss, "off").status_code == 403
    assert client.post(f"{PEOPLE}/{boss}/hand-over", headers=partner).status_code == 403


# The last owner


def test_nobody_takes_away_the_last_owner_who_can_sign_in(client, approver, partner_id):
    everything = me(client, approver).json()["permissions"]
    boss = me(client, approver).json()["id"]
    added = [each for each in everything if each != "own"]
    assert give(client, approver, partner_id, role="partner", added=added).status_code == 200
    partner = sign_in(client, "test-partner")  # may do all an owner may, without being one
    with session_scope(client.app.state.session_factory) as session:
        session.add(User(username="test-no-password", role=Role.APPROVER))
        off = User(username="test-off", role=Role.APPROVER, password_hash="x", switched_off_at=datetime.now(UTC))
        session.add(off)

    for refused in (switch(client, partner, boss, "off"), give(client, partner, boss, role="partner")):
        assert refused.status_code == 400 and "at least one approver" in refused.json()["detail"]
    add(client, "test-second-approver", Role.APPROVER)
    assert switch(client, partner, boss, "off").status_code == 200


def test_handing_over_makes_one_owner_of_another(client, approver, partner_id):
    client.app.state.mailer = mailer = PretendMailer()
    with session_scope(client.app.state.session_factory) as session:
        session.get(User, partner_id).email = "partner@example.com"
        session.scalars(select(User).where(User.username == "test-approver")).one().email = "boss@example.com"
    partner = sign_in(client, "test-partner")

    assert client.post(f"{PEOPLE}/{partner_id}/hand-over", headers=approver).status_code == 200

    assert me(client, partner).json()["role"] == "approver"
    assert me(client, approver).json()["role"] == "partner"
    assert client.post(f"{PEOPLE}/{partner_id}/hand-over", headers=approver).status_code == 403
    assert {to for to, text in mailer.sent if "handed CARDLOT over" in text} == {
        "boss@example.com",
        "partner@example.com",
    }
    with client.app.state.session_factory() as session:
        assert session.scalars(select(AuditLog).where(AuditLog.action == "user.hand_over")).one()


def test_it_isnt_handed_to_someone_who_cant_sign_in_or_to_oneself(client, approver, partner_id):
    boss = me(client, approver).json()["id"]
    with session_scope(client.app.state.session_factory) as session:
        session.add(User(username="test-no-password", role=Role.PARTNER))
    no_password = people(client, approver)[0]["test-no-password"]["id"]
    switch(client, approver, partner_id, "off")
    for person in (boss, no_password, partner_id):
        assert client.post(f"{PEOPLE}/{person}/hand-over", headers=approver).status_code == 400
    listed, _ = people(client, approver)
    assert {name for name, each in listed.items() if each["role"] == "approver"} == {"test-approver"}


def test_the_browser_that_signs_in_by_itself_is_never_one_switched_off(session):
    first = session.scalars(select(User).where(User.role == Role.APPROVER)).one()
    second = User(username="test-second", role=Role.APPROVER)
    session.add(second)
    first.switched_off_at = datetime.now(UTC)
    session.flush()
    assert auth.auto_sign_in(session)[1] is second
    with pytest.raises(BookkeepingError, match="switched off"):
        new_link(session, first, "http://test")


# A login with a last day (#435)


def move_last_day(client, username, day):
    """As if time went by: a day that is over can't be picked."""
    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(User).where(User.username == username)).one().last_day = day


def test_an_accountants_login_looks_only_and_ends_after_its_last_day(client, approver):
    token = invite(client, approver, role="accountant", last_day="2099-04-30")
    assert accept(client, token).status_code == 200
    accountant = sign_in(client, "test-sam")
    assert client.get("/api/bookkeeping/year-end/2026/package", headers=accountant).status_code == 200
    assert client.post("/api/bookkeeping/year-end/2026/profit-split", headers=accountant).status_code == 403
    sam = people(client, approver)[0]["test-sam"]
    assert sam["last_day"] == "2099-04-30"

    move_last_day(client, "test-sam", date(2020, 4, 30))

    assert me(client, accountant).status_code == 401
    body = {"username": "test-sam", "password": TEST_PASSWORD}
    refused = client.post("/api/auth/sign-in", json=body)
    assert refused.status_code == 401 and "2020-04-30" in refused.json()["detail"]
    longer = client.put(f"{PEOPLE}/{sam['id']}/last-day", json={"last_day": None}, headers=approver)
    assert longer.status_code == 200
    assert me(client, sign_in(client, "test-sam")).status_code == 200


def test_an_invitation_stops_when_the_last_day_of_its_sender_is_over(client, approver):
    token = invite(client, approver)
    move_last_day(client, "test-approver", date(2020, 4, 30))
    assert client.post("/api/auth/invitation", json={"token": token}).status_code == 400


def test_a_last_day_is_not_over_yet_and_never_an_approvers(client, approver, partner_id):
    def refused(url, **body):
        answer = client.request("PUT" if "last-day" in url else "POST", url, json=body, headers=approver)
        assert answer.status_code == 400
        return answer.json()["detail"]

    url = f"{PEOPLE}/{partner_id}/last-day"
    assert "over yet" in refused(url, last_day="2020-01-01")
    assert "over yet" in refused(INVITATIONS, **SAM | {"last_day": "2020-01-01"})
    assert "approver" in refused(INVITATIONS, **SAM | {"role": "approver", "last_day": "2099-01-01"})
    client.put(url, json={"last_day": "2099-01-01"}, headers=approver)
    assert "Take that date away" in client.post(f"{PEOPLE}/{partner_id}/hand-over", headers=approver).json()["detail"]
