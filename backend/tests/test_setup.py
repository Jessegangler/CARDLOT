"""The "Bring your data over from Xero" screen's counts: GET /api/bookkeeping/setup."""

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

    assert status["accounts"] > 100  # the chart is seeded on start
    assert [status[key] for key in ("xero_history_entries", "cards", "statement_lines")] == [0, 0, 0]
