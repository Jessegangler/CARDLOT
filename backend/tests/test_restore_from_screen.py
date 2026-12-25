"""Restoring from the screen (#263): asked on screen, done at the next start, undone the same way. Made-up data."""

import gc

import pytest
from conftest import THIS_PC, THIS_PC_ADDRESS, sign_in
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.errors import BookkeepingError
from cardlot.models import Card, CardStatus, RestoreNote, SecondStep, User
from cardlot.services.backups import back_up
from cardlot.services.cards import next_serial
from cardlot.services.restore_pending import restore_from_command_line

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
    return TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)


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

    # CL-000002 was added after the backup: someone looks at it before anything goes to eBay again.
    [added] = status["cards"]
    assert (added["serial"], status["compared"]) == ("CL-000002", True) and "Added after the backup" in added["what"]
    too_soon = client.delete("/api/backups/restore/ebay-hold", headers=headers)
    assert too_soon.status_code == 400 and "1 card on the list" in too_soon.json()["detail"]
    settled = client.post(f"/api/backups/restore/cards/{added['id']}/settle", headers=headers)
    assert settled.json()["cards"] == []

    lifted = client.delete("/api/backups/restore/ebay-hold", headers=headers)
    assert lifted.json()["ebay_on_hold"] is False

    undo = client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    assert undo.status_code == 200, undo.text
    client = restart(client, tmp_path)
    assert cards(client) == ["CL-000001", "CL-000002"]
    assert client.get("/api/backups/restore", headers=sign_in(client, "test-approver")).json()["cards"] == []


def test_nobody_is_signed_in_by_an_old_session_in_a_backup(client, tmp_path):
    headers = sign_in(client, "test-approver")
    plan = client.app.state.backup_plan
    daily = back_up(plan).path  # a whole copy, sessions included
    client.close()
    client.app.state.session_factory.kw["bind"].dispose()
    gc.collect()
    restore_from_command_line(plan, daily)
    assert restart(client, tmp_path).get("/api/auth/me", headers=headers).status_code == 401


def test_saving_today_first_never_deletes_the_backup_picked_to_restore(client, tmp_path):
    headers = sign_in(client, "test-approver")
    for _ in range(3):  # three backup files are kept: the oldest is next to go
        client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
        assert client.post("/api/backups", headers=headers).status_code == 200
    oldest = client.get("/api/backups", headers=headers).json()["zips"][-1]["name"]

    asked = client.post("/api/backups/restore", json={"name": oldest, "confirm": "RESTORE"}, headers=headers)
    assert asked.status_code == 200, asked.text

    client = restart(client, tmp_path)
    status = client.get("/api/backups/restore", headers=sign_in(client, "test-approver")).json()
    assert status["last"]["ok"] is True, status["last"]["reason"]
    assert cards(client) == ["CL-000001"]


def test_work_done_after_pressing_restore_is_saved_listed_and_can_be_undone(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    client.post("/api/backups", headers=headers)
    backup = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    client.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    # CARDLOT stays open until someone closes it, so work goes on.
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)

    client = restart(client, tmp_path)
    headers = sign_in(client, "test-approver")
    status = client.get("/api/backups/restore", headers=headers).json()
    assert cards(client) == ["CL-000001"], status
    assert [card["serial"] for card in status["cards"]] == ["CL-000002"]
    with client.app.state.session_factory() as session:
        assert next_serial(session) == "CL-000003"

    client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    client = restart(client, tmp_path)
    assert cards(client) == ["CL-000001", "CL-000002"]


def set_status(client, status):
    with client.app.state.session_factory() as session:
        session.query(Card).one().status = status
        session.commit()


def test_a_card_sold_after_the_backup_cant_be_listed_again_until_its_sale_is_entered_again(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    client.post("/api/backups", headers=headers)
    backup = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    set_status(client, CardStatus.SOLD)
    client.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    client = restart(client, tmp_path)
    headers = sign_in(client, "test-approver")
    [sold] = client.get("/api/backups/restore", headers=headers).json()["cards"]
    assert sold["what"] == "It was sold. CARDLOT now has it on Hold."
    with pytest.raises(BookkeepingError, match="still to be checked after the restore"):
        set_status(client, CardStatus.LISTED)
    set_status(client, CardStatus.SOLD)
    assert client.get("/api/backups/restore", headers=headers).json()["cards"] == []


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


def test_a_browser_on_another_device_never_restores(client):
    headers = sign_in(client, "test-approver")
    client.post("/api/backups", headers=headers)
    backup = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    body = {"name": backup, "confirm": "RESTORE"}
    # The website forwards /api, so only the address the browser was pointed at gives a phone or a tunnel away.
    for elsewhere in ({"Host": "192.168.1.20:5173"}, {"X-Forwarded-For": "192.168.1.30"}):
        for path in ("/api/backups/restore", "/api/backups/restore/undo"):
            refused = client.post(path, json=body, headers=headers | elsewhere)
            assert refused.status_code == 400 and "only done on the PC" in refused.json()["detail"]
    assert client.get("/api/backups/restore", headers=headers).json()["pending"] is None


def test_online_it_restores_from_any_browser_and_restarts_itself(client, tmp_path):
    headers, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    backup, _data = newest_zip(client, headers)
    with client.app.state.session_factory() as session:  # online both need the second step
        session.add_all(SecondStep(user_id=user.id, secret="TEST") for user in session.query(User))
        session.commit()
    restarts = []
    client.app.state.restart = lambda: restarts.append("restart")
    elsewhere = TestClient(client.app, base_url="https://cards.example.com", client=("203.0.113.5", 50000))

    wrong = elsewhere.post("/api/backups/restore", json={"name": backup, "confirm": "yes"}, headers=headers)
    refused = elsewhere.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=accountant)
    assert wrong.status_code == 400 and refused.status_code == 403
    assert restarts == []

    asked = elsewhere.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    assert asked.json()["pending"] == backup and asked.json()["restarts_itself"]
    assert restarts == ["restart"]


def drop(client, headers, name, data):
    return client.post("/api/backups/restore/check", files={"file": (name, data)}, headers=headers)


def newest_zip(client, headers):
    """Save a backup now, and return the name and the bytes of its ZIP."""
    assert client.post("/api/backups", headers=headers).status_code == 200
    name = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    return name, client.get(f"/api/backups/zips/{name}/download", headers=headers).content


def test_dropping_another_file_never_replaces_the_one_waiting_to_go_back(client, tmp_path):
    headers = sign_in(client, "test-approver")
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    _, one_card = newest_zip(client, headers)
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    _, two_cards = newest_zip(client, headers)
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    assert drop(client, headers, "TEST backup.zip", one_card).status_code == 200
    asked = client.post("/api/backups/restore", json={"confirm": "RESTORE"}, headers=headers)
    assert asked.json()["pending"] == "TEST backup.zip"

    drop(client, headers, "TEST backup.zip", two_cards)  # only looked at, never asked for

    client = restart(client, tmp_path)
    assert cards(client) == ["CL-000001"]
    # With nothing waiting any more, the next file can be dropped.
    assert drop(client, sign_in(client, "test-approver"), "TEST backup.zip", two_cards).status_code == 200


def restore_one_card_of_two(client, tmp_path):
    """Two cards in the books, and a backup from when there was one put back. Returns the client and headers."""
    headers = sign_in(client, "test-approver")
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    backup, _ = newest_zip(client, headers)
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    client.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    client = restart(client, tmp_path)
    assert cards(client) == ["CL-000001"]
    return client, sign_in(client, "test-approver")


def test_saving_backups_after_a_restore_never_deletes_the_books_undo_puts_back(client, tmp_path):
    client, headers = restore_one_card_of_two(client, tmp_path)
    for _ in range(3):  # three backup files are kept
        assert client.post("/api/backups", headers=headers).status_code == 200

    undo = client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    assert undo.status_code == 200, undo.text
    assert cards(restart(client, tmp_path)) == ["CL-000001", "CL-000002"]


def test_taking_back_a_restore_keeps_undo_for_the_one_before(client, tmp_path):
    client, headers = restore_one_card_of_two(client, tmp_path)
    backup = client.get("/api/backups", headers=headers).json()["zips"][0]["name"]
    client.post("/api/backups/restore", json={"name": backup, "confirm": "RESTORE"}, headers=headers)
    assert client.delete("/api/backups/restore", headers=headers).json()["last"]["ok"] is True

    undo = client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    assert undo.status_code == 200, undo.text


def test_a_restore_with_cardlot_closed_ends_undo_for_the_one_before(client, tmp_path):
    client, headers = restore_one_card_of_two(client, tmp_path)
    plan = client.app.state.backup_plan
    backup = back_up(plan)
    client.close()
    client.app.state.session_factory.kw["bind"].dispose()
    gc.collect()
    restore_from_command_line(plan, backup.path)

    client = restart(client, tmp_path)
    headers = sign_in(client, "test-approver")
    assert client.get("/api/backups/restore", headers=headers).json()["last"] is None
    undo = client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    assert undo.status_code == 400 and "no restore to undo" in undo.json()["detail"]


def test_a_refused_restore_with_cardlot_open_keeps_the_books_undo_puts_back(client, tmp_path):
    client, headers = restore_one_card_of_two(client, tmp_path)
    plan = client.app.state.backup_plan
    backup = back_up(plan)
    for _ in range(3):  # three backup files are kept
        with pytest.raises(BookkeepingError, match="in use|open|Close"):
            restore_from_command_line(plan, backup.path)

    undo = client.post("/api/backups/restore/undo", json={"confirm": "RESTORE"}, headers=headers)
    assert undo.status_code == 200, undo.text
