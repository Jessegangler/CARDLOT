"""Sign-in switched off (CARDLOT_SIGN_IN, the default while testing): no password, this computer only."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from cardlot.api import create_app
from cardlot.config import load_settings
from cardlot.db import session_scope
from cardlot.models import AuditLog, Role
from cardlot.services import auth
from cardlot.services.auth import DEFAULT_USERNAME, create_user

TEST_PASSWORD = "test-password-123"
THIS_COMPUTER = ("127.0.0.1", 50000)
ANOTHER_COMPUTER = ("192.168.1.20", 50000)
# The browser's Host header, which Vite's /api proxy passes through unchanged.
LOCAL_BROWSER = {"Host": "localhost:5173"}


def local_client(app, client=THIS_COMPUTER):
    return TestClient(app, client=client, headers=LOCAL_BROWSER)


def make_app(tmp_path, sign_in_required=False, role=Role.APPROVER):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", sign_in_required)
    with session_scope(app.state.session_factory) as session:
        create_user(session, "test-user", TEST_PASSWORD, role)
    return app


@pytest.mark.parametrize(("value", "required"), [(None, False), ("off", False), (" On ", True)])
def test_setting_is_read_from_the_environment(monkeypatch, value, required):
    monkeypatch.delenv("CARDLOT_SIGN_IN", raising=False)
    if value is not None:
        monkeypatch.setenv("CARDLOT_SIGN_IN", value)
    assert load_settings().sign_in_required is required


def test_an_unknown_setting_stops_the_app(monkeypatch):
    monkeypatch.setenv("CARDLOT_SIGN_IN", "yes please")
    with pytest.raises(ValueError, match="CARDLOT_SIGN_IN"):
        load_settings()


@pytest.mark.parametrize("sign_in", [None, "off"])
def test_online_it_refuses_to_start_with_sign_in_off(monkeypatch, sign_in):
    monkeypatch.setenv("CARDLOT_ONLINE", "on")
    monkeypatch.delenv("CARDLOT_SIGN_IN", raising=False)
    if sign_in:
        monkeypatch.setenv("CARDLOT_SIGN_IN", sign_in)
    with pytest.raises(ValueError, match="CARDLOT_SIGN_IN must be on"):
        load_settings()
    monkeypatch.setenv("CARDLOT_SIGN_IN", "on")
    assert load_settings().sign_in_required


def test_refused_when_sign_in_is_on(tmp_path):
    client = local_client(make_app(tmp_path, sign_in_required=True))
    assert client.post("/api/auth/auto-sign-in").status_code == 404


def test_creates_one_user_without_a_password_when_there_is_no_approver(tmp_path):
    client = local_client(make_app(tmp_path, role=Role.PARTNER))
    users = [client.post("/api/auth/auto-sign-in").json()["user"] for _ in range(2)]
    assert users[0] == users[1]
    assert users[0]["username"] == DEFAULT_USERNAME
    assert users[0]["role"] == "approver"
    refused = client.post("/api/auth/sign-in", json={"username": DEFAULT_USERNAME, "password": ""})
    assert refused.status_code == 401


def test_two_requests_at_the_very_first_start_both_get_in(tmp_path, monkeypatch):
    client = local_client(create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", False))
    assert client.post("/api/auth/auto-sign-in").status_code == 200
    # The second request looks before the first one has saved the user, then looks again.
    looks = iter([lambda session: None, auth._first_approver])
    monkeypatch.setattr(auth, "_first_approver", lambda session: next(looks)(session))
    assert client.post("/api/auth/auto-sign-in").json()["user"]["username"] == DEFAULT_USERNAME


def test_signs_this_computer_in_and_records_it(tmp_path):
    app = make_app(tmp_path)
    client = local_client(app)

    response = client.post("/api/auth/auto-sign-in")
    assert response.status_code == 200
    assert response.json()["user"]["username"] == "test-user"
    headers = {"Authorization": f"Bearer {response.json()['token']}"}
    assert client.get("/api/auth/me", headers=headers).json()["role"] == "approver"
    with session_scope(app.state.session_factory) as session:
        uses = session.scalars(select(AuditLog).where(AuditLog.action == "user.auto_sign_in")).all()
        assert len(uses) == 1


def test_refused_for_other_computers(tmp_path):
    client = local_client(make_app(tmp_path), ANOTHER_COMPUTER)
    assert client.post("/api/auth/auto-sign-in").status_code == 404


@pytest.mark.parametrize("host", ["localhost:5173", "127.0.0.1:5173", "[::1]:5173"])
def test_accepts_every_local_address(tmp_path, host):
    client = local_client(make_app(tmp_path))
    assert client.post("/api/auth/auto-sign-in", headers={"Host": host}).status_code == 200


def test_refused_when_the_browser_is_on_another_computer(tmp_path):
    """npm run dev -- --host: Vite forwards from this computer, but a phone on the Wi-Fi asked for its LAN address."""
    client = local_client(make_app(tmp_path))
    assert client.post("/api/auth/auto-sign-in", headers={"Host": "192.168.1.20:5173"}).status_code == 404


@pytest.mark.parametrize("header", [{"X-Forwarded-For": "203.0.113.7"}, {"Forwarded": "for=203.0.113.7"}])
def test_refused_through_a_forwarding_proxy(tmp_path, header):
    client = local_client(make_app(tmp_path))
    assert client.post("/api/auth/auto-sign-in", headers=header).status_code == 404


def test_password_sign_in_still_works(tmp_path):
    client = local_client(make_app(tmp_path, sign_in_required=True))
    response = client.post("/api/auth/sign-in", json={"username": "test-user", "password": TEST_PASSWORD})
    assert response.status_code == 200
