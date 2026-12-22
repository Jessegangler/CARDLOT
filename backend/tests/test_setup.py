"""A new install starts empty, and the Imports and exports screen counts what came in."""

from fastapi.testclient import TestClient

from cardlot.db import session_scope
from cardlot.models import Role
from cardlot.services.auth import create_user

TEST_PASSWORD = "test-password-123"


def test_setup_status_counts_each_kind_of_data(tmp_path, monkeypatch):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import create_app

    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files")
    with session_scope(app.state.session_factory) as db:
        create_user(db, "test-approver", TEST_PASSWORD, Role.APPROVER)
    client = TestClient(app)
    token = client.post("/api/auth/sign-in", json={"username": "test-approver", "password": TEST_PASSWORD}).json()

    status = client.get("/api/bookkeeping/setup", headers={"Authorization": f"Bearer {token['token']}"}).json()

    assert status == {"accounts": 0, "xero_history_entries": 0, "cards": 0, "statement_lines": 0}  # a new install


def test_new_install_fills_its_chart_from_the_recommended_one(tmp_path, monkeypatch):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import create_app

    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files")
    with session_scope(app.state.session_factory) as db:
        create_user(db, "test-approver", TEST_PASSWORD, Role.APPROVER)
    client = TestClient(app)
    token = client.post("/api/auth/sign-in", json={"username": "test-approver", "password": TEST_PASSWORD}).json()
    client.headers["Authorization"] = f"Bearer {token['token']}"
    base = "/api/bookkeeping/accounts"

    assert "1290 Card Inventory" in client.get(f"{base}/posting-rule-check").json()["missing"]
    only_rules = client.post(f"{base}/recommended", json={"posting_rule_accounts_only": True}).json()["added"]
    assert "Venmo" in only_rules and "6060 Cleaning and Maintenance" not in only_rules
    assert client.get(f"{base}/posting-rule-check").json() == {"missing": []}

    everything_else = client.post(f"{base}/recommended", json={}).json()["added"]
    assert "6060 Cleaning and Maintenance" in everything_else and "Venmo" not in everything_else
