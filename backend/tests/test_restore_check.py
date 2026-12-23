"""Checking a backup before restoring it from the screen (#263). Changes nothing. Made-up books only."""

import json
import zipfile

from conftest import sign_in

from cardlot.models import Card

PURCHASE = {
    "entry_date": "2026-12-01",
    "reference": "TEST stock",
    "cards": [{"description": "TEST card", "price_cents": 500}],
    "cards_total_cents": 500,
    "payment": {"method": "bank"},
}


def zip_name(client, headers):
    return client.get("/api/backups", headers=headers).json()["zips"][0]["name"]


def test_a_listed_backup_is_checked_and_says_what_would_be_lost(client):
    headers = sign_in(client, "test-approver")
    client.post("/api/backups", headers=headers)
    name = zip_name(client, headers)
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)

    checked = client.get(f"/api/backups/{name}/check", headers=headers).json()
    assert checked["backup"]["counts"]["cards"] == 0 and checked["now"]["counts"]["cards"] == 1
    assert checked["lost"] == ["1 card and 1 entry were added after this backup. Restoring takes them away."]
    assert checked["backup"]["made_at"] and checked["backup"]["files"] == 0
    with client.app.state.session_factory() as session:
        assert session.query(Card).count() == 1  # nothing changed


def test_a_dropped_file_is_checked_the_same_way(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/backups", headers=headers)
    name = zip_name(client, headers)
    data = (tmp_path / "backups" / name).read_bytes()
    checked = client.post("/api/backups/restore/check", files={"file": (name, data)}, headers=headers)
    assert checked.status_code == 200, checked.text
    assert checked.json()["lost"] == []

    refused = client.post("/api/backups/restore/check", files={"file": ("TEST.pdf", b"TEST")}, headers=headers)
    assert refused.status_code == 400 and "isn't a CARDLOT backup" in refused.json()["detail"]
    uploaded = tmp_path / "backups" / "uploaded"
    assert [path.name for path in uploaded.iterdir()] == [name]  # kept for the restore
    junk = client.post("/api/backups/restore/check", files={"file": ("TEST.zip", b"TEST")}, headers=headers)
    assert junk.status_code == 400
    # A new drop clears the older one, and a file that fails the check isn't kept either.
    assert list(uploaded.iterdir()) == []


def test_a_backup_from_a_newer_cardlot_is_refused(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/backups", headers=headers)
    original = tmp_path / "backups" / zip_name(client, headers)
    newer = tmp_path / "TEST newer.zip"
    with zipfile.ZipFile(original) as source, zipfile.ZipFile(newer, "w") as copy:
        for info in source.infolist():
            data = source.read(info)
            if info.filename == "CARDLOT-backup.json":
                data = json.dumps({**json.loads(data), "cardlot_version": "99.0.0"}).encode()
            copy.writestr(info.filename, data)
    checked = client.post(
        "/api/backups/restore/check", files={"file": ("TEST newer.zip", newer.read_bytes())}, headers=headers
    )
    assert checked.status_code == 400 and "Update CARDLOT first" in checked.json()["detail"]


def test_only_the_approver_checks(client):
    accountant = sign_in(client, "test-accountant")
    assert (
        client.post("/api/backups/restore/check", files={"file": ("x.zip", b"x")}, headers=accountant).status_code
        == 403
    )
