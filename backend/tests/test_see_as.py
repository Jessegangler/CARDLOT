"""#583: seeing CARDLOT as someone else shows what they see, and can't do anything as them. Every login is made up."""

import re

import pytest
from conftest import sign_in
from sqlalchemy import select
from test_roles import add, give, history

from cardlot import deps
from cardlot.db import session_scope, start_transaction
from cardlot.models import AuditLog, Role, User, utcnow
from cardlot.permissions import ROUTE_PERMISSIONS, Permission
from cardlot.services.auth import open_session

STOP = "/api/auth/see-as"
CONTACTS = "/api/bookkeeping/contacts"
CONTACT = {"name": "TEST Contact"}
HOME_LINKS = "/api/business/home-links"


@pytest.fixture
def approver(client):
    return sign_in(client, "test-approver")


def see_as(client, headers, user_id):
    return client.post(f"/api/users/{user_id}/see-as", headers=headers)


def test_an_owner_sees_what_someone_sees_and_goes_back(client, approver):
    helper_id = add(client, "test-helper", Role.HELPER)
    assert see_as(client, approver, helper_id).status_code == 200

    seen = client.get("/api/auth/me", headers=approver).json()
    helper = client.get("/api/auth/me", headers=sign_in(client, "test-helper")).json()
    assert seen.pop("seen_by") and helper.pop("seen_by") is None
    assert seen == helper
    assert client.get("/api/inventory/cards", headers=approver).status_code == 200
    assert client.get("/api/bookkeeping/accounts", headers=approver).status_code == 403
    # Only this session: the same approver signed in elsewhere goes on as themselves.
    elsewhere = sign_in(client, "test-approver")
    assert client.post(CONTACTS, json=CONTACT, headers=elsewhere).status_code == 201

    assert client.delete(STOP, headers=approver).status_code == 200
    assert client.get("/api/auth/me", headers=approver).json()["username"] == "test-approver"
    assert client.post(CONTACTS, json=CONTACT, headers=approver).status_code == 201
    assert "Looked at CARDLOT as test-helper" in " ".join(history(client, approver))


def test_nothing_can_be_done_as_them(client, approver):
    """Every route that saves, as someone who may do everything. Their login stays theirs, and no backup leaves."""
    see_as(client, approver, add(client, "test-second-approver", Role.APPROVER))
    theirs = {"/api/auth/email", "/api/auth/sessions", "/api/auth/second-step", "/api/backups/{name}/download"}

    def entries():
        with session_scope(client.app.state.session_factory) as session:
            return len(session.scalars(select(AuditLog.id)).all())

    before = entries()
    for (method, path), permission in ROUTE_PERMISSIONS.items():
        if permission is Permission.OPEN or path == STOP or (method == "GET" and path not in theirs):
            continue
        answer = client.request(method, re.sub(r"\{\w+\}", "1", path), headers=approver)
        assert answer.status_code == 403 and "nothing is saved" in answer.json()["detail"], (method, path)
    assert entries() == before


def test_a_save_that_waits_while_see_as_starts_keeps_its_own_name(client, approver, monkeypatch):
    """The save passed the check as the approver. While it waits for its turn, another tab starts "See as"."""
    second_id = add(client, "test-second-approver", Role.APPROVER)
    token = approver["Authorization"].removeprefix("Bearer ")

    def wait_for_turn(session):
        with session_scope(client.app.state.session_factory) as other_tab:
            open_session(other_tab, token).seeing_as_id = second_id
        start_transaction(session)

    monkeypatch.setattr(deps, "start_transaction", wait_for_turn)
    assert client.put(HOME_LINKS, json=[], headers=approver).status_code == 200
    assert client.get("/api/auth/me", headers=approver).json()["username"] == "test-second-approver"
    with session_scope(client.app.state.session_factory) as session:
        saved = session.scalars(select(AuditLog).order_by(AuditLog.id.desc())).first()
        assert (saved.username, "shortcuts on Home" in saved.detail) == ("test-approver", True)


def test_a_login_that_is_switched_off_opens_nothing_more(client, approver):
    """Also when a session of theirs is still there, and also while it sees CARDLOT as someone else."""
    see_as(client, approver, add(client, "test-helper", Role.HELPER))
    with session_scope(client.app.state.session_factory) as session:
        user = session.scalars(select(User).where(User.username == "test-approver")).one()
        user.switched_off_at = utcnow()
    assert client.get("/api/auth/me", headers=approver).status_code == 401
    assert client.delete(STOP, headers=approver).status_code == 401


def test_nobody_sees_more_than_with_their_own_role(client, approver):
    partner_id = add(client, "test-partner", Role.PARTNER)
    other_id = add(client, "test-other", Role.PARTNER)
    partner = sign_in(client, "test-partner")
    assert see_as(client, partner, other_id).status_code == 403
    assert give(client, approver, partner_id, role="partner", added=["people"]).status_code == 200
    boss = client.get("/api/auth/me", headers=approver).json()["id"]
    assert see_as(client, partner, boss).status_code == 403
    assert see_as(client, partner, partner_id).status_code == 400
    assert see_as(client, partner, other_id).status_code == 200

    # The other one may do more from now on, so looking stops at once. Going back still works.
    assert give(client, approver, other_id, role="partner", added=["post"]).status_code == 200
    assert client.get("/api/inventory/cards", headers=partner).status_code == 403
    assert client.delete(STOP, headers=partner).status_code == 200
    assert client.get("/api/inventory/cards", headers=partner).status_code == 200
