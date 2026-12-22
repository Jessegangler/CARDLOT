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
    assert client.get("/api/backups", headers=headers).json() == {
        "second_folder": None,
        "second_folder_found": False,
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
