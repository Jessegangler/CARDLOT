"""The testing-only automatic sign-in (CARDLOT_AUTO_SIGN_IN_USER): off by default, this computer only."""

from fastapi.testclient import TestClient
from sqlalchemy import select

from cardlot.api import create_app
from cardlot.config import load_settings
from cardlot.db import session_scope
from cardlot.models import AuditLog, Role
from cardlot.services.auth import create_user

TEST_PASSWORD = "test-password-123"
THIS_COMPUTER = ("127.0.0.1", 50000)
ANOTHER_COMPUTER = ("192.168.1.20", 50000)


def make_app(tmp_path, auto_sign_in_user):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", auto_sign_in_user)
    with session_scope(app.state.session_factory) as session:
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
    return app


def test_off_unless_the_setting_names_a_user(tmp_path, monkeypatch):
    monkeypatch.delenv("CARDLOT_AUTO_SIGN_IN_USER", raising=False)
    assert load_settings().auto_sign_in_user is None

    client = TestClient(make_app(tmp_path, None), client=THIS_COMPUTER)
    assert client.post("/api/auth/auto-sign-in").status_code == 404


def test_setting_is_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("CARDLOT_AUTO_SIGN_IN_USER", " Jesse ")
    assert load_settings().auto_sign_in_user == "jesse"


def test_signs_this_computer_in_and_records_it(tmp_path):
    app = make_app(tmp_path, "test-approver")
    client = TestClient(app, client=THIS_COMPUTER)

    response = client.post("/api/auth/auto-sign-in")
    assert response.status_code == 200
    assert response.json()["user"]["username"] == "test-approver"
    headers = {"Authorization": f"Bearer {response.json()['token']}"}
    assert client.get("/api/auth/me", headers=headers).json()["role"] == "approver"
    with session_scope(app.state.session_factory) as session:
        uses = session.scalars(select(AuditLog).where(AuditLog.action == "user.auto_sign_in")).all()
        assert len(uses) == 1


def test_refused_for_other_computers(tmp_path):
    client = TestClient(make_app(tmp_path, "test-approver"), client=ANOTHER_COMPUTER)
    assert client.post("/api/auth/auto-sign-in").status_code == 404


def test_unknown_user_is_explained(tmp_path):
    client = TestClient(make_app(tmp_path, "nobody"), client=THIS_COMPUTER)
    response = client.post("/api/auth/auto-sign-in")
    assert response.status_code == 401
    assert "nobody" in response.json()["detail"]


def test_password_sign_in_still_works(tmp_path):
    client = TestClient(make_app(tmp_path, "test-approver"), client=THIS_COMPUTER)
    response = client.post("/api/auth/sign-in", json={"username": "test-approver", "password": TEST_PASSWORD})
    assert response.status_code == 200
