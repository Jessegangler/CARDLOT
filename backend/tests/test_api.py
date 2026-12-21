from fastapi.testclient import TestClient


def test_health(tmp_path, monkeypatch):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import app

    assert TestClient(app).get("/api/health").json()["status"] == "ok"
