"""Restoring from the screen (#263): asked on screen, done at the next start, undone the same way. Made-up data."""

import gc

from conftest import sign_in
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.models import Card, RestoreNote
from cardlot.services.cards import next_serial

PURCHASE = {
    "entry_date": "2026-12-01",
    "reference": "TEST stock",
    "cards": [{"description": "TEST card", "price_cents": 500}],
    "cards_total_cents": 500,
    "payment": {"method": "bank"},
}


def restart(client, tmp_path):
    """Close CARDLOT and start it again, as the Windows starter does."""
    client.close()
    client.app.state.session_factory.kw["bind"].dispose()
    gc.collect()  # on Windows a connection left for the collector keeps the file open
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", backups_dir=tmp_path / "backups")
    return TestClient(app)


def cards(client):
    with client.app.state.session_factory() as session:
        return [card.serial for card in session.query(Card).order_by(Card.serial)]


def test_restore_asked_on_screen_is_done_at_the_next_start_and_can_be_undone(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    assert client.post("/api/backups", headers=headers).status_code == 200
    backup = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    assert cards(client) == ["CL-000001", "CL-000002"]

    refused = client.post("/api/backups/restore", json={"name": backup, "confirm": "ok"}, headers=headers)
    assert refused.status_code == 400 and "Type RESTORE" in refused.json()["detail"]
    asked = client.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    assert asked.status_code == 200, asked.text
    assert asked.json()["pending"] == backup
    assert cards(client) == ["CL-000001", "CL-000002"]  # nothing changes until the next start

    client = restart(client, tmp_path)
    headers = sign_in(client, "test-approver")
    status = client.get("/api/backups/restore", headers=headers).json()
    assert cards(client) == ["CL-000001"], status
    assert status["pending"] is None and status["last"]["ok"] is True and status["ebay_on_hold"] is True
    with client.app.state.session_factory() as session:
        note = session.query(RestoreNote).one()
        assert note.serial_floor == "CL-000002" and note.asked_by == "test-approver"
        assert next_serial(session) == "CL-000003"  # never CL-000002 again: eBay may know it

    lifted = client.delete("/api/backups/restore/ebay-hold", headers=headers)
    assert lifted.json()["ebay_on_hold"] is False

    undo = client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    assert undo.status_code == 200, undo.text
    client = restart(client, tmp_path)
    assert cards(client) == ["CL-000001", "CL-000002"]


def test_a_restore_can_be_taken_back_before_the_restart_and_only_the_approver_asks(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/backups", headers=headers)
    backup = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    client.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    assert client.delete("/api/backups/restore", headers=headers).json()["pending"] is None
    accountant = sign_in(client, "test-accountant")
    body = {"name": backup, "confirm": "RESTORE"}
    assert client.post("/api/backups/restore", json=body, headers=accountant).status_code == 403
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    client = restart(client, tmp_path)
    assert cards(client) == ["CL-000001"]  # nothing was restored
