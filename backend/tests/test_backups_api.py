"""Settings > Backups over HTTP. The books here are made up."""

import sqlite3
from contextlib import closing
from dataclasses import replace

import pytest
from conftest import TEST_PASSWORD, sign_in

from cardlot.db import session_scope
from cardlot.models import Role
from cardlot.services.auth import create_user


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def test_back_up_now_shows_in_the_list_and_downloads(client, headers, tmp_path):
    listed = client.get("/api/backups", headers=headers).json()
    assert {key: listed[key] for key in ("second_folder", "second_folder_found", "second_folder_from", "backups")} == {
        "second_folder": None,
        "second_folder_found": False,
        "second_folder_from": None,
        "backups": [],
    }

    made = client.post("/api/backups", headers=headers).json()
    assert made["problems"] == []
    (backup,) = made["backups"]
    assert backup["passed_check"] and not backup["in_second_folder"]
    assert client.get("/api/backups", headers=headers).json()["backups"] == [backup]

    download = client.get(f"/api/backups/{backup['name']}/download", headers=headers)
    assert len(download.content) == backup["size_bytes"]
    assert backup["name"] in download.headers["content-disposition"]
    (tmp_path / "downloaded.db").write_bytes(download.content)
    with closing(sqlite3.connect(tmp_path / "downloaded.db")) as copy:
        assert copy.execute("SELECT COUNT(*) FROM users").fetchone() == (2,)


def test_a_copy_nobody_checked_says_so(client, headers, tmp_path):
    (tmp_path / "backups").mkdir()
    (tmp_path / "backups" / "cardlot-20261201-080000.db").write_bytes(b"TEST")
    (backup,) = client.get("/api/backups", headers=headers).json()["backups"]
    assert (backup["name"], backup["passed_check"]) == ("cardlot-20261201-080000.db", False)


def test_it_says_whether_the_second_folder_is_there(client, headers, tmp_path):
    second = tmp_path / "second"
    client.app.state.backup_plan = replace(client.app.state.backup_plan, second_dir=second)
    made = client.post("/api/backups", headers=headers).json()
    assert (made["second_folder"], made["second_folder_found"]) == (str(second), False)
    assert "can't be found" in made["problems"][0]
    second.mkdir()
    made = client.post("/api/backups", headers=headers).json()
    assert made["second_folder_found"] and made["backups"][0]["in_second_folder"] and made["problems"] == []


def test_a_failed_backup_says_why_and_shows_under_the_bell(client, headers, tmp_path):
    (tmp_path / "backups").write_text("TEST: a file where the folder should be")
    made = client.post("/api/backups", headers=headers).json()
    assert made["backups"] == []
    assert "The backup was not made" in made["problems"][0]
    (warning,) = client.get("/api/notifications", headers=headers).json()
    assert (warning["screen"], warning["account_id"]) == ("backups", None)


@pytest.mark.parametrize("name", ["test.db", "cardlot-checked-20200101-000000.db", "..%2Ftest.db", "%2Fetc%2Fpasswd"])
def test_only_a_name_from_the_list_downloads(client, headers, name):
    client.post("/api/backups", headers=headers)
    assert client.get(f"/api/backups/{name}/download", headers=headers).status_code == 404


def test_only_the_approver_sees_makes_or_downloads_backups(client, headers):
    name = client.post("/api/backups", headers=headers).json()["backups"][0]["name"]
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    for username in ("test-partner", "test-accountant"):
        other = sign_in(client, username)
        assert client.get("/api/backups", headers=other).status_code == 403
        assert client.post("/api/backups", headers=other).status_code == 403
        assert client.get(f"/api/backups/{name}/download", headers=other).status_code == 403
    assert client.get("/api/backups").status_code == 401


def test_a_second_folder_picked_in_settings_gets_a_copy_at_once_and_wins_over_windows(
    client, headers, tmp_path, tmp_path_factory
):
    windows = tmp_path / "TEST windows folder"
    windows.mkdir()
    client.app.state.backup_plan = replace(client.app.state.backup_plan, second_dir=windows)
    client.post("/api/backups", headers=headers)
    drive = tmp_path_factory.mktemp("TEST drive")  # outside CARDLOT's data folder, like a real drive

    picked = client.put("/api/backups/second-folder", json={"folder": str(drive)}, headers=headers).json()
    assert picked["problems"] == []
    assert (picked["second_folder"], picked["second_folder_from"]) == (
        str((drive / "CARDLOT-backups").resolve()),
        "settings",
    )
    assert picked["backups"][0]["in_second_folder"] and picked["second_copy_last_worked"]
    assert list((drive / "CARDLOT-backups").glob("cardlot-checked-*.db"))

    forgot = client.delete("/api/backups/second-folder", headers=headers).json()
    assert (forgot["second_folder"], forgot["second_folder_from"]) == (str(windows), "windows")


def test_a_second_folder_must_be_real_and_outside_cardlots_own_folders(client, headers, tmp_path):
    put = lambda folder: client.put("/api/backups/second-folder", json={"folder": folder}, headers=headers)  # noqa: E731
    assert "can't be found" in put(str(tmp_path / "TEST unplugged")).json()["detail"]
    assert "whole folder" in put("TEST relative").json()["detail"]
    assert "data folder" in put(str(tmp_path)).json()["detail"]
    accountant = sign_in(client, "test-accountant")
    refused = client.put("/api/backups/second-folder", json={"folder": str(tmp_path)}, headers=accountant)
    assert refused.status_code == 403


def test_the_practice_copy_never_uses_a_second_folder(client, headers, tmp_path_factory):
    drive = tmp_path_factory.mktemp("TEST drive")
    client.put("/api/backups/second-folder", json={"folder": str(drive)}, headers=headers)
    client.app.state.backup_plan = replace(client.app.state.backup_plan, choice_allowed=False)
    listed = client.get("/api/backups", headers=headers).json()
    assert (listed["second_folder"], listed["can_choose_folder"], listed["places"]) == (None, False, [])
    assert client.put("/api/backups/second-folder", json={"folder": str(drive)}, headers=headers).status_code == 400
