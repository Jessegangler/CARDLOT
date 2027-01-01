"""Settings › Users and roles, and Settings › Notifications (issue 146). Every login here is made up."""

from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import AuditLog, Notification, Role, User
from cardlot.services.auth import create_user
from cardlot.services.notifications import BACKUP_FAILED, BANK_LINES, fill_missing_kinds


def add_partner(client, username="test-partner"):
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, username, TEST_PASSWORD, Role.PARTNER)
    return sign_in(client, username)


def user_id(client, headers, username):
    return next(u["id"] for u in client.get("/api/users", headers=headers).json() if u["username"] == username)


def test_everyone_sees_the_logins_without_any_password_hash(client):
    partner = add_partner(client)
    users = client.get("/api/users", headers=partner).json()
    assert {u["username"] for u in users} == {"test-approver", "test-accountant", "test-partner"}
    shown = {"id", "username", "display_name", "role", "business_role_id", "business_role", "picture_url"}
    assert all(set(u) == shown for u in users)


def test_only_the_approver_changes_roles_and_it_is_audited(client):
    approver, partner = sign_in(client, "test-approver"), add_partner(client)
    accountant = sign_in(client, "test-accountant")
    target = user_id(client, approver, "test-partner")
    for someone in (partner, accountant):
        assert client.patch(f"/api/users/{target}", json={"role": "approver"}, headers=someone).status_code == 403

    changed = client.patch(f"/api/users/{target}", json={"role": "approver"}, headers=approver)
    assert changed.status_code == 200 and changed.json()["role"] == "approver"
    with client.app.state.session_factory() as session:
        details = list(session.scalars(select(AuditLog.detail).where(AuditLog.action == "user.role")))
    assert details == ["test-partner: partner -> approver"]
    # The new role works on the token the person already has, but not on themselves (#437).
    other = user_id(client, approver, "test-accountant")
    assert client.patch(f"/api/users/{other}", json={"role": "partner"}, headers=partner).status_code == 200
    assert client.patch(f"/api/users/{target}", json={"role": "partner"}, headers=partner).status_code == 403


def test_the_last_approver_keeps_the_role(client):
    approver = sign_in(client, "test-approver")
    me = user_id(client, approver, "test-approver")
    refused = client.patch(f"/api/users/{me}", json={"role": "partner"}, headers=approver)
    assert refused.status_code == 400 and "at least one approver" in refused.json()["detail"]
    with client.app.state.session_factory() as session:
        assert session.get(User, me).role == Role.APPROVER
        assert session.scalars(select(AuditLog).where(AuditLog.action == "user.role")).first() is None
    assert client.patch("/api/users/999", json={"role": "partner"}, headers=approver).status_code == 404
    assert client.patch(f"/api/users/{me}", json={"role": "boss"}, headers=approver).status_code == 422


def notices(client, headers):
    return [n["title"] for n in client.get("/api/notifications", headers=headers).json()]


def add_notices(client, *notices_):
    with session_scope(client.app.state.session_factory) as session:
        session.add_all(notices_)


def test_a_kind_switched_off_is_hidden_for_that_person_only_and_comes_back(client):
    approver, partner = sign_in(client, "test-approver"), add_partner(client)
    add_notices(
        client,
        Notification(title="TEST warning", screen="backups", kind=BACKUP_FAILED),
        *(Notification(title=f"TEST bank line {n}", screen="reconcile", kind=BANK_LINES) for n in range(60)),
    )
    off = {"kinds": [{"kind": BANK_LINES, "shown": False}]}
    saved = client.put("/api/users/me/notification-settings", json=off, headers=partner).json()["kinds"]
    assert next(k for k in saved if k["kind"] == BANK_LINES) == {
        "kind": BANK_LINES,
        "label": "New bank transactions to match",
        "shown": False,
        "locked": False,
    }

    assert notices(client, partner) == ["TEST warning"]  # 60 hidden lines don't push the warning out
    assert len(notices(client, approver)) == 50

    on = {"kinds": [{"kind": BANK_LINES, "shown": True}]}
    client.put("/api/users/me/notification-settings", json=on, headers=partner)
    assert len(notices(client, partner)) == 50
    with client.app.state.session_factory() as session:
        details = list(session.scalars(select(AuditLog.detail).where(AuditLog.action == "user.notification_settings")))
    assert details == ["New bank transactions to match: off", "New bank transactions to match: on"]


def test_warnings_cant_be_switched_off_and_unknown_kinds_are_refused(client):
    partner = add_partner(client)
    url = "/api/users/me/notification-settings"
    kinds = client.get(url, headers=partner).json()["kinds"]
    assert {k["kind"]: k["locked"] for k in kinds} == {
        "bank_lines": False,
        "bank_feed_stopped": True,
        "backup_failed": True,
        "low_value_count": False,
        "show_entries": False,
        "achievements": False,
        "calendar_reminder": False,
        "sticky_note": False,
        "todo_overdue": False,
        "show_job": False,
        "show_money": False,
        "show_drive": False,
        "paper_expires": False,
        "ebay_listing_not_ended": True,
        "ebay_auction_unsold": False,
        "ebay_sold": False,
        "ebay_sold_twice": True,
        "ebay_payout": False,
        "ebay_not_received": False,
        "ebay_account_closed": True,
        "connection_broke": False,
        "bank_file_due": False,
        "below_lowest_asked": False,
        "below_lowest_answered": False,
        "sabo_sales": False,
        "sabo_acquisitions": False,
        "sabo_bookkeeping": False,
        "sabo_operations": False,
    }
    both = {"kinds": [{"kind": BANK_LINES, "shown": False}, {"kind": BACKUP_FAILED, "shown": False}]}
    refused = client.put(url, json=both, headers=partner)
    assert refused.status_code == 400 and "always on" in refused.json()["detail"]
    assert all(k["shown"] for k in client.get(url, headers=partner).json()["kinds"])  # nothing was saved
    assert client.put(url, json={"kinds": [{"kind": "TEST nope", "shown": False}]}, headers=partner).status_code == 400


def test_notices_without_a_kind_are_always_shown_and_old_ones_get_their_kind(client):
    partner = add_partner(client)
    add_notices(
        client,
        Notification(title="TEST old bank line", screen="reconcile"),
        Notification(title="TEST something new", screen="reconcile", kind="TEST unregistered"),
    )
    off = {"kinds": [{"kind": BANK_LINES, "shown": False}]}
    client.put("/api/users/me/notification-settings", json=off, headers=partner)
    assert notices(client, partner) == ["TEST something new", "TEST old bank line"]

    with session_scope(client.app.state.session_factory) as session:
        fill_missing_kinds(session)
    assert notices(client, partner) == ["TEST something new"]
