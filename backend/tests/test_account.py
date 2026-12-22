"""Settings › Account (#146): the display name and a new password."""

from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import AuditLog, AuthToken, User

NEW_PASSWORD = "a-new-password-456"


def _audit(client, action):
    with session_scope(client.app.state.session_factory) as session:
        return [row.detail for row in session.scalars(select(AuditLog).where(AuditLog.action == action))]


def test_renaming_yourself_is_saved_and_logged(client):
    headers = sign_in(client, "test-approver")
    response = client.patch("/api/users/me", json={"display_name": "  Jesse   G "}, headers=headers)
    assert response.status_code == 200
    assert response.json()["display_name"] == "Jesse G"
    assert client.get("/api/auth/me", headers=headers).json()["display_name"] == "Jesse G"
    assert _audit(client, "user.rename") == ["test-approver -> Jesse G"]


def test_renaming_changes_only_your_own_name(client):
    client.patch("/api/users/me", json={"display_name": "Jesse"}, headers=sign_in(client, "test-approver"))
    accountant = client.get("/api/auth/me", headers=sign_in(client, "test-accountant")).json()
    assert accountant["display_name"] == ""


def test_an_empty_or_too_long_name_is_refused(client):
    headers = sign_in(client, "test-approver")
    assert client.patch("/api/users/me", json={"display_name": "   "}, headers=headers).status_code == 400
    assert client.patch("/api/users/me", json={"display_name": "x" * 61}, headers=headers).status_code == 400


def test_a_new_password_works_and_signs_out_the_other_sessions(client):
    this_browser = sign_in(client, "test-approver")
    other_browser = sign_in(client, "test-approver")
    body = {"current_password": TEST_PASSWORD, "new_password": NEW_PASSWORD}
    assert client.post("/api/auth/change-password", json=body, headers=this_browser).status_code == 200

    assert client.get("/api/auth/me", headers=this_browser).status_code == 200
    assert client.get("/api/auth/me", headers=other_browser).status_code == 401
    old = client.post("/api/auth/sign-in", json={"username": "test-approver", "password": TEST_PASSWORD})
    assert old.status_code == 401
    new = client.post("/api/auth/sign-in", json={"username": "test-approver", "password": NEW_PASSWORD})
    assert new.status_code == 200
    assert _audit(client, "user.password_change") == ["signed out 1 other session(s)"]


def test_a_wrong_current_password_changes_nothing_and_keeps_you_signed_in(client):
    headers = sign_in(client, "test-approver")
    body = {"current_password": "not-the-password", "new_password": NEW_PASSWORD}
    response = client.post("/api/auth/change-password", json=body, headers=headers)
    assert response.status_code == 400
    assert response.json()["detail"] == "The current password is wrong."
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    assert client.post("/api/auth/sign-in", json={"username": "test-approver", "password": TEST_PASSWORD}).is_success


def test_a_short_new_password_is_refused(client):
    headers = sign_in(client, "test-approver")
    body = {"current_password": TEST_PASSWORD, "new_password": "short"}
    assert client.post("/api/auth/change-password", json=body, headers=headers).status_code == 400


def test_changing_your_password_leaves_other_people_signed_in(client):
    accountant = sign_in(client, "test-accountant")
    body = {"current_password": TEST_PASSWORD, "new_password": NEW_PASSWORD}
    client.post("/api/auth/change-password", json=body, headers=sign_in(client, "test-approver"))
    assert client.get("/api/auth/me", headers=accountant).status_code == 200
    with session_scope(client.app.state.session_factory) as session:
        accountant_id = session.scalars(select(User.id).where(User.username == "test-accountant")).one()
        assert session.scalars(select(AuthToken).where(AuthToken.user_id == accountant_id)).first() is not None
