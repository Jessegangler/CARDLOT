"""Letting CARDLOT support look inside for 24 hours (#445)."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import sign_in
from sqlalchemy import select
from test_front_desk import ADDRESS, PAT, SAM, desk, two  # noqa: F401 (fixtures)

from cardlot.db import session_scope
from cardlot.front_desk import accounts
from cardlot.front_desk.headers import SUPPORT
from cardlot.models import AuditLog, SupportVisit


@pytest.fixture
def helper(two):  # noqa: F811
    """Pat of business 2 is also support, and wants to look at business 1."""
    with session_scope(two.session_factory) as session:
        accounts.make_helper(session, accounts.load(session, PAT), True)
    return two.sign_in(PAT)


def come_in(two, helper):  # noqa: F811
    two.app.state.watch.look()
    return helper.post("/api/businesses/enter", json={"number": 1})


def to_help(two, browser):  # noqa: F811
    two.app.state.watch.look()
    return [each["name"] for each in browser.get("/api/businesses").json()["to_help"]]


def test_support_comes_in_only_when_the_owner_says_so(two, helper):  # noqa: F811
    sam = two.sign_in(SAM)
    assert to_help(two, helper) == [] and come_in(two, helper).status_code == 404
    assert helper.get("/api/business").json()["display_name"] == "TEST Beta"  # still where they were

    ends_at = datetime.fromisoformat(sam.post("/api/support").json()["until"])
    assert timedelta(hours=23) < ends_at - datetime.now(UTC) <= timedelta(hours=24)
    assert to_help(two, helper) == ["TEST Alpha"] and to_help(two, sam) == []
    said = come_in(two, helper).json()["user"]
    assert (said["display_name"], said["account"]) == ("CARDLOT support", "1.-1")
    assert helper.get("/api/business").json()["display_name"] == "TEST Alpha"
    assert helper.get("/api/support").json()["is_support"] and not sam.get("/api/support").json()["is_support"]
    assert "cardlot-support" not in sam.get("/api/users").text  # nobody can give it a role or a password

    sam.delete("/api/support")
    assert helper.get("/api/business").status_code == 401
    assert come_in(two, helper).status_code == 404


def test_support_changes_nothing_and_takes_no_lists(two, helper):  # noqa: F811
    two.sign_in(SAM).post("/api/support")
    come_in(two, helper)
    for path in ("/api/inventory/cards", "/api/dashboard", "/api/users/me/notification-settings", "/api/history"):
        assert helper.get(path).status_code in (200, 404), path
    for method, path in (
        ("PATCH", "/api/users/me"),
        ("PUT", "/api/show-jobs"),
        ("DELETE", "/api/support"),
        ("POST", "/api/support"),
        ("GET", "/api/backups"),
        ("GET", "/api/bookkeeping/year-end/2026/package"),
        ("GET", "/api/bookkeeping/accounts/export"),
        ("GET", "/api/bookkeeping/accounts/pdf"),
        ("GET", "/api/performance/owners/1/pdf"),
    ):
        assert helper.request(method, path, json={}).status_code == 403, path
    allowed = helper.get("/api/auth/me").json()["permissions"]
    assert not {"export", "tax_documents", "account", "people", "post"} & set(allowed)


def test_it_ends_by_itself_and_everyone_sees_it_until_then(two, helper):  # noqa: F811
    sam = two.sign_in(SAM)
    sam.post("/api/support")
    come_in(two, helper)
    factory = two.server.apps[1].state.session_factory
    with session_scope(factory) as session:
        kept = [(row.username, row.action, row.detail) for row in session.scalars(select(AuditLog))]
        session.scalars(select(SupportVisit)).one().ends_at = datetime.now(UTC) - timedelta(seconds=1)
    assert ("sam", "support.let_in", "") in kept and ("system", "support.came_in", "TEST pat") in kept
    assert helper.get("/api/business").status_code == 401
    assert sam.get("/api/support").json()["until"] is None


def test_each_visit_is_in_history(two, helper):  # noqa: F811
    """Support was still signed in from the visit before, and came back without a line in History."""
    sam = two.sign_in(SAM)
    sam.post("/api/support")
    come_in(two, helper)
    sam.post("/api/support")  # longer, still the same visit
    assert helper.get("/api/business").status_code == 200
    sam.delete("/api/support")
    sam.post("/api/support")
    assert helper.get("/api/business").status_code == 401
    assert come_in(two, helper).status_code == 200 and helper.get("/api/business").status_code == 200
    with session_scope(two.server.apps[1].state.session_factory) as session:
        came = session.scalars(select(AuditLog).where(AuditLog.action == "support.came_in")).all()
        assert len(came) == 2


def test_nobody_else_gets_in_this_way(two):  # noqa: F811
    sam, pat = two.sign_in(SAM), two.sign_in(PAT)
    sam.post("/api/support")
    assert come_in(two, pat).status_code == 404
    assert pat.get("/api/business", headers={SUPPORT: "yes"}).json()["display_name"] == "TEST Beta"
    assert two.browser().get("/api/business", headers={SUPPORT: "yes"}).status_code == 401


def test_who_stops_helping_is_out_at_once(two, helper):  # noqa: F811
    two.sign_in(SAM).post("/api/support")
    come_in(two, helper)
    with session_scope(two.session_factory) as session:
        accounts.make_helper(session, accounts.load(session, PAT), False)
    assert helper.get("/api/business").status_code == 403


def test_on_your_own_computer_there_is_no_support(client):
    me = sign_in(client, "test-approver")
    assert client.get("/api/support", headers=me).json() == {"can_be_let_in": False, "until": None, "is_support": False}
    assert client.post("/api/support", headers=me).status_code == 400
