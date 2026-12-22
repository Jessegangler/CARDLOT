"""The practice copy (CARDLOT_PRACTICE_COPY, scripts/start-practice-copy.bat) cannot reach the real books."""

import pytest
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.config import load_settings
from cardlot.practice_copy import MARKER_FILE_NAME, open_practice_folder

LIVE_SETTINGS = {
    "CARDLOT_DB_URL": "sqlite:///TEST-real-books.db",
    "PLAID_CLIENT_ID": "TEST-id",
    "PLAID_SECRET": "TEST-secret",
    "EBAY_CLIENT_ID": "TEST-id",
    "EBAY_CLIENT_SECRET": "TEST-secret",
    "WHATNOT_API_TOKEN": "TEST-token",
    "YOUTUBE_API_KEY": "TEST-key",
    "YOUTUBE_CHANNEL": "@TEST",
}


@pytest.fixture
def live_settings(monkeypatch, tmp_path):
    """A computer where the real copy is fully connected."""
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    for name, value in LIVE_SETTINGS.items():
        monkeypatch.setenv(name, value)


def test_it_ignores_the_real_database_and_every_live_connection(live_settings, monkeypatch, tmp_path):
    monkeypatch.setenv("CARDLOT_PRACTICE_COPY", "on")
    settings = load_settings()
    assert settings.practice_copy
    assert settings.db_url == f"sqlite:///{tmp_path / 'cardlot.db'}"
    assert (settings.plaid, settings.ebay, settings.whatnot, settings.youtube) == (None, None, None, None)


def test_the_real_copy_keeps_its_database_and_connections(live_settings, monkeypatch):
    monkeypatch.delenv("CARDLOT_PRACTICE_COPY", raising=False)
    settings = load_settings()
    assert not settings.practice_copy
    assert settings.db_url == LIVE_SETTINGS["CARDLOT_DB_URL"]
    assert None not in (settings.plaid, settings.ebay, settings.whatnot, settings.youtube)


def test_its_folder_is_made_empty_the_first_time_and_kept_after_that(tmp_path):
    folder = tmp_path / "CARDLOT-practice-data"
    open_practice_folder(folder)
    assert [file.name for file in folder.iterdir()] == [MARKER_FILE_NAME]
    (folder / "cardlot.db").write_text("TEST practice books")
    open_practice_folder(folder)
    assert (folder / "cardlot.db").read_text() == "TEST practice books"


def test_it_refuses_a_folder_that_could_be_the_real_books(tmp_path):
    (tmp_path / "cardlot.db").write_text("TEST real books")
    with pytest.raises(ValueError, match="could be the real books"):
        open_practice_folder(tmp_path)
    assert [file.name for file in tmp_path.iterdir()] == ["cardlot.db"]


@pytest.mark.parametrize("practice_copy", [True, False])
def test_the_browser_is_told_which_copy_it_is(practice_copy):
    app = create_app("sqlite://", practice_copy=practice_copy)
    assert TestClient(app).get("/api/health").json()["practice_copy"] is practice_copy
