"""#583: seeing CARDLOT as someone else shows what they see, and can't do anything as them. Every login is made up."""

import re

import pytest
from conftest import sign_in
from sqlalchemy import select
from test_roles import add, give, history

from cardlot.db import session_scope
from cardlot.models import AuditLog, Role
from cardlot.permissions import ROUTE_PERMISSIONS, Permission

STOP = "/api/auth/see-as"
CONTACTS = "/api/bookkeeping/contacts"
CONTACT = {"name": "TEST Contact"}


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
