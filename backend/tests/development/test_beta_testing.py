"""Settings › Beta testing (#475): it never touches the real books, and what it clears can always come back."""

import gc
import json
import os
import sqlite3
from contextlib import closing

import pytest
from conftest import THIS_PC, THIS_PC_ADDRESS, session_of, sign_in
from fastapi.testclient import TestClient
from test_inventory_imports import whole_database
from test_made_up_businesses import BUSINESSES, ROOT
from test_six_sheets import bring_in

from cardlot.api import create_app
from cardlot.development import clear_everything
from cardlot.development.routes import router
from cardlot.errors import BookkeepingError
from cardlot.practice_copy import MARKER_FILE_NAME, MARKER_TEXT
from cardlot.services import backup_zip

PAGE = "/api/beta-testing"
CLEAR = f"{PAGE}/clear"
EVERYTHING = {"what": "everything"}
PURCHASE = {
    "entry_date": "2026-12-01",
    "reference": "TEST stock",
    "post_now": True,
    "cards": [{"description": "TEST card", "price_cents": 500}],
    "cards_total_cents": 500,
    "payment": {"method": "bank"},
}
# Every route of the page, found by itself, so a new one is tried too.
ROUTES = sorted((method, route.path) for route in router.routes for method in route.methods)


@pytest.fixture
def client(practice_client):
    return practice_client


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def ask(client, method, path, headers):
    body = EVERYTHING if method == "POST" else None
    return client.request(method, path.replace("{name}", BUSINESSES[0]), json=body, headers=headers)


def fill(client, headers):
    """A card with a photo, a sale, an entry, a logo: something in the database and on disk."""
    bought = client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    assert bought.status_code == 200, bought.text
    card_id = bought.json()["cards"][0]["id"]
    sale = {
        "entry_date": "2026-12-02",
        "reference": "TEST sale",
        "post_now": True,
        "cards": [{"card_id": card_id, "price_cents": 900}],
        "payment_method": "venmo",
        "buyer_state": "OH",
    }
    sold = client.post("/api/bookkeeping/events/direct-sale", json=sale, headers=headers)
    assert sold.status_code == 200, sold.text
    photos = client.app.state.files_dir / "card-photos"
    photos.mkdir(parents=True)
    (photos / "TEST-front.jpg").write_bytes(b"TEST picture")


def files_in(folder):
    return {str(path.relative_to(folder)): path.read_bytes() for path in folder.rglob("*") if path.is_file()}


# Never the real books


def real_books_with_a_wrong_flag(client, _tmp_path):
    client.app.state.practice_copy = False


def no_marker(_client, tmp_path):
    (tmp_path / MARKER_FILE_NAME).unlink()


def another_marker(_client, tmp_path):
    (tmp_path / MARKER_FILE_NAME).write_text("TEST something else")


def files_of_the_real_books(client, tmp_path):
    set_plan(client, files_dir=tmp_path.parent / "real" / "files")


def backups_of_the_real_books(client, tmp_path):
    set_plan(client, backups_dir=tmp_path.parent / "real" / "backups")


def files_kept_nowhere(client, _tmp_path):
    set_plan(client, files_dir=None)


def no_backups(client, _tmp_path):
    client.app.state.backup_plan = None


def set_plan(client, **changes):
    plan = client.app.state.backup_plan
    client.app.state.backup_plan = type(plan)(**(vars(plan) | changes))


NOT_THE_PRACTICE_COPY = [
    real_books_with_a_wrong_flag,
    no_marker,
    another_marker,
    files_of_the_real_books,
    backups_of_the_real_books,
    files_kept_nowhere,
    no_backups,
]


@pytest.mark.parametrize(("method", "path"), ROUTES)
def test_every_call_is_refused_unless_it_is_certainly_the_practice_copy(client, headers, tmp_path, method, path):
    fill(client, headers)
    state, plan = client.app.state, client.app.state.backup_plan
    before = whole_database(client), files_in(tmp_path / "files"), files_in(tmp_path / "backups")
    for change in NOT_THE_PRACTICE_COPY:
        change(client, tmp_path)
        for state.sign_in_required in (True, False):
            refused = ask(client, method, path, headers)
            assert refused.status_code == 403, change.__name__
            assert "only works in the practice copy" in refused.json()["detail"]
        state.practice_copy, state.backup_plan = True, plan
        (tmp_path / MARKER_FILE_NAME).write_text(MARKER_TEXT, encoding="utf-8")
    assert (whole_database(client), files_in(tmp_path / "files"), files_in(tmp_path / "backups")) == before
    assert ask(client, method, path, headers).status_code == 200  # and it does work in the practice copy


def test_there_are_three_calls_to_refuse():
    assert ROUTES == [
        ("GET", PAGE),
        ("GET", f"{PAGE}/dummy-files/{{name}}/download"),
        ("POST", CLEAR),
    ]


@pytest.fixture
def real_folder(tmp_path_factory):
    """A made-up "real" CARDLOT in a folder of its own, closed."""
    folder = tmp_path_factory.mktemp("TEST-real")
    app = create_app(f"sqlite:///{folder / 'cardlot.db'}", folder / "files", backups_dir=folder / "backups")
    app.state.session_factory.kw["bind"].dispose()
    (folder / "files").mkdir()
    (folder / "files" / "TEST-receipt.pdf").write_bytes(b"TEST receipt")
    return folder


def as_practice_copy(database, files_dir, backups_dir):
    app = create_app(f"sqlite:///{database}", files_dir, False, backups_dir=backups_dir, practice_copy=True)
    client = TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)
    return client, session_of(client, client.post("/api/auth/auto-sign-in"))


@pytest.mark.parametrize(("method", "path"), ROUTES)
def test_the_real_books_opened_with_the_practice_setting_on_are_refused(real_folder, method, path):
    client, headers = as_practice_copy(real_folder / "cardlot.db", real_folder / "files", real_folder / "backups")
    assert ask(client, method, path, headers).status_code == 403
    assert files_in(real_folder / "files") == {"TEST-receipt.pdf": b"TEST receipt"}


def link(at, to):
    try:
        os.symlink(to, at, target_is_directory=to.is_dir())
    except OSError:
        pytest.skip("this Windows account may not make links")


@pytest.mark.parametrize("linked", ["cardlot.db", "files"])
def test_a_link_in_the_practice_folder_to_the_real_books_is_followed_and_refused(real_folder, tmp_path, linked):
    (tmp_path / MARKER_FILE_NAME).write_text(MARKER_TEXT)
    link(tmp_path / linked, real_folder / linked)
    client, headers = as_practice_copy(tmp_path / "cardlot.db", tmp_path / "files", tmp_path / "backups")
    assert client.post(CLEAR, json=EVERYTHING, headers=headers).status_code == 403
    assert files_in(real_folder / "files") == {"TEST-receipt.pdf": b"TEST receipt"}


def test_a_link_among_the_files_to_the_real_ones_stops_the_clear(client, headers, real_folder, tmp_path):
    fill(client, headers)
    link(tmp_path / "files" / "TEST-link", real_folder / "files")
    before = whole_database(client)
    refused = client.post(CLEAR, json=EVERYTHING, headers=headers)
    assert refused.status_code == 400 and "link to another folder" in refused.json()["detail"]
    assert whole_database(client) == before
    assert files_in(real_folder / "files") == {"TEST-receipt.pdf": b"TEST receipt"}


# What is cleared can come back


def test_everything_goes_and_the_backup_brings_it_all_back_with_the_photos(client, headers, tmp_path):
    fill(client, headers)
    books, files = whole_database(client), files_in(tmp_path / "files")
    assert files

    backup = client.post(CLEAR, json=EVERYTHING, headers=headers).json()
    assert backup["files_left"] == 0
    assert files_in(tmp_path / "files") == {}
    assert client.get("/api/auth/me", headers=headers).status_code == 200  # still signed in

    never_used = tmp_path / "TEST-new.db"
    create_app(f"sqlite:///{never_used}")
    now, new = whole_database(client), tables_of(never_used)
    logins = {"users", "auth_tokens", "known_devices", "sign_in_tries"}
    assert {name: rows for name, rows in now.items() if name not in logins} == {
        name: new[name] for name in now.keys() - logins
    }
    with closing(sqlite3.connect(tmp_path / "test.db")) as db:
        assert db.execute("SELECT action, detail FROM audit_log").fetchall() == [("everything.clear", backup["backup"])]
        assert db.execute("SELECT count(*) FROM inventory_imports").fetchone() == (0,)

    asked = client.post("/api/backups/restore", json={"name": backup["backup"], "confirm": "RESTORE"}, headers=headers)
    assert asked.status_code == 200, asked.text
    client = restarted(client, tmp_path)
    # The backup leaves out who is signed in, and a restore writes down what it did.
    not_books = {"auth_tokens", "sign_in_tries", "restore_notes", "restored_cards"}
    back = whole_database(client)
    assert {name: rows for name, rows in back.items() if name not in not_books} == {
        name: rows for name, rows in books.items() if name not in not_books
    }
    assert files_in(tmp_path / "files") == files


def tables_of(database):
    with closing(sqlite3.connect(database)) as books:
        names = [name for (name,) in books.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
        return {name: sorted(books.execute(f'SELECT * FROM "{name}"'), key=repr) for name in names}


def restarted(client, tmp_path):
    client.close()
    client.app.state.session_factory.kw["bind"].dispose()
    gc.collect()  # on Windows a connection left for the collector keeps the file open
    client, _headers = as_practice_copy(tmp_path / "test.db", tmp_path / "files", tmp_path / "backups")
    return client


@pytest.mark.parametrize("what", ["cards", "everything"])
def test_a_backup_that_fails_its_check_stops_the_clear(client, headers, tmp_path, monkeypatch, what):
    fill(client, headers)
    before = whole_database(client), files_in(tmp_path / "files")

    def damaged(path):
        raise BookkeepingError(f"{path.name} is damaged.")

    monkeypatch.setattr(backup_zip, "check_zip", damaged)
    refused = client.post(CLEAR, json={"what": what}, headers=headers)
    assert refused.status_code == 400 and "Nothing was cleared" in refused.json()["detail"]
    assert (whole_database(client), files_in(tmp_path / "files")) == before


def test_when_the_books_cannot_be_cleared_the_files_stay(client, headers, tmp_path, monkeypatch):
    fill(client, headers)
    before = whole_database(client), files_in(tmp_path / "files")

    def fails(_session):
        raise BookkeepingError("TEST")

    monkeypatch.setattr(clear_everything, "add_first_rows", fails)
    assert client.post(CLEAR, json=EVERYTHING, headers=headers).status_code == 400
    assert (whole_database(client), files_in(tmp_path / "files")) == before


def test_a_clear_never_throws_away_an_older_backup(client, headers, tmp_path):
    fill(client, headers)
    made = [client.post(CLEAR, json=EVERYTHING, headers=headers).json()["backup"] for _ in range(5)]
    assert sorted(made) == sorted(path.name for path in backup_zip.zips(tmp_path / "backups"))
    assert backup_zip.check_zip(tmp_path / "backups" / made[0])["files"] == 1


# The dummy files


def test_each_dummy_file_comes_in_with_the_right_cards_and_cost_after_everything_is_cleared(client, headers, tmp_path):
    listed = client.get(PAGE, headers=headers).json()["dummy_files"]
    assert [file["name"] for file in listed] == BUSINESSES
    for file in listed:
        expected = json.loads((ROOT / file["name"] / "expected.json").read_text())["inventory_file"]
        answer = client.get(f"{PAGE}/dummy-files/{file['name']}/download", headers=headers)
        path = tmp_path / answer.headers["Content-Disposition"].split('"')[1]
        path.write_bytes(answer.content)

        bring_in(client, headers, path)

        now = client.get(PAGE, headers=headers).json()
        assert (now["cards"], now["cost_cents"], now["last_file"]) == (file["cards"], file["cost_cents"], path.name)
        assert (file["cards"], file["cost_cents"]) == (expected["cards"], expected["cost_cents"])
        cleared = client.post(CLEAR, json=EVERYTHING, headers=headers).json()
        now = client.get(PAGE, headers=headers).json()
        assert (now["cards"], now["cost_cents"], now["last_file"]) == (0, 0, None)
        assert now["newest_backup"] == cleared["backup"]


def test_only_a_listed_dummy_file_can_be_downloaded(client, headers):
    for name in ("nobody", "..", "%2e%2e%2f%2e%2e"):
        assert client.get(f"{PAGE}/dummy-files/{name}/download", headers=headers).status_code == 404
