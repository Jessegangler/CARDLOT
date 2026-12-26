"""Watching a server with several businesses (#445): what the desk, the watcher and our own list hear, and what never
gets there."""

import logging
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_front_desk import ADDRESS, PAT, SAM, desk, two  # noqa: F401 (fixtures)

from cardlot.config import DeskSettings, load_desk_settings
from cardlot.db import session_scope
from cardlot.errors import BookkeepingError
from cardlot.front_desk import watching
from cardlot.front_desk.app import create_desk
from cardlot.front_desk.watching import Watch, in_words
from cardlot.models import Card
from cardlot.offsite import STATE_FILE
from cardlot.troubles import CountSlowPages, Troubles

NOW = datetime.now(UTC)
PASSWORD = "TEST-password-of-at-least-32-characters"
SECRET = "TEST buyer Jordan paid $4,000"


@pytest.fixture
def troubles():
    made = Troubles()
    made.listen()
    yield made
    made.stop()


@pytest.fixture
def watch(two, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setattr(watching.shutil, "disk_usage", lambda _folder: SimpleNamespace(total=100, free=60))
    monkeypatch.setattr(
        "cardlot.services.how_it_goes.backups.newest_good", lambda _folder: SimpleNamespace(made_at=NOW)
    )
    for app in two.server.apps.values():
        app.state.backups_dir = tmp_path
    return Watch(
        two.app.state.businesses,
        two.server,
        two.folder,
        ADDRESS,
        Troubles(),
        tmp_path / "offsite",
        lambda _address: None,
    )


def texts(watch):
    watch.look()
    return [problem["text"] for problem in watch.now()["problems"]]


def test_errors_are_counted_without_their_own_words(troubles):
    for _ in range(2):
        try:
            raise ValueError(SECRET)
        except ValueError:
            logging.getLogger("cardlot.services.cards").exception("Sold to %s", SECRET)
    logging.getLogger("cardlot.mailer").error("No mail for %s", SECRET)
    logging.getLogger("cardlot.mailer").warning("TEST not an error")
    said = troubles.errors()
    assert sorted(each.times for each in said) == [1, 2]
    assert {each.what.split(" at ")[0] for each in said} == {"ValueError", "Problem"}
    assert "Jordan" not in repr(said)


def test_an_error_that_nothing_caught_is_placed_in_our_own_code(troubles):
    with pytest.raises(ValueError) as failed:
        watching._time("TEST")
    logging.getLogger("uvicorn.error").error("Exception in ASGI application", exc_info=failed.value)
    assert troubles.errors()[0].what.startswith("ValueError at front_desk/watching.py:")


def test_a_slow_page_is_named_as_it_is_in_the_code(troubles):
    app = FastAPI()
    app.add_api_route("/api/people/{name}", lambda name: name)
    app.add_middleware(CountSlowPages, troubles=troubles, slow_seconds=0)
    TestClient(app).get("/api/people/Jordan?q=Jordan")
    assert [each.what for each in troubles.slow_ones()] == ["GET /api/people/{name}"]


def test_the_watcher_hears_what_is_wrong_and_no_names(two, watch, tmp_path, monkeypatch):  # noqa: F811
    assert texts(watch) == []
    two.server.apps[1].state.troubles.emit(logging.makeLogRecord({"msg": SECRET, "pathname": "TEST.py"}))
    monkeypatch.setattr(watching.shutil, "disk_usage", lambda _folder: SimpleNamespace(total=100, free=10))
    (tmp_path / "offsite").mkdir()
    (tmp_path / "offsite" / STATE_FILE).write_text(
        f'{{"copied_at": "{NOW.isoformat()}", "copy_problem": "TEST where"}}'
    )
    watch._certificate_ends = lambda _address: NOW + timedelta(days=3)
    watch._certificate = None
    said = texts(watch)
    assert [text.split(".")[0] for text in said] == [
        "Business 1 had errors",
        "The server's disk is almost full",
        "The web address's certificate ends soon, and Caddy didn't renew it",
        "The backups don't reach the other company",
    ]
    assert not any(private in str(said) for private in ("TEST", "Jordan"))


def test_a_business_that_does_not_answer_shuts_people_out(two, watch):  # noqa: F811
    two.server.fails = "how-it-goes"
    watch.look()
    assert watch.now()["problems"][1] == {"text": "Business 2 doesn't answer.", "shuts_out": True}


def test_a_business_that_answers_with_an_error_hides_no_other(two, watch, monkeypatch):  # noqa: F811
    ask = two.server.ask

    def busy(number, what, details):
        if number == 1:
            raise BookkeepingError("TEST Someone else is saving something big.")
        return ask(number, what, details)

    monkeypatch.setattr(two.server, "ask", busy)
    two.server.apps[2].state.troubles.emit(logging.makeLogRecord({"msg": SECRET, "pathname": "TEST.py"}))
    assert [text.split(".")[0] for text in texts(watch)] == ["Business 1 doesn't answer", "Business 2 had errors"]
    assert "Doesn't answer" in in_words(two.app.state.businesses, two.server, two.versions)


def test_a_look_that_stopped_is_a_problem_itself(watch):
    watch.look()
    watch._looked.at -= timedelta(hours=1)
    assert "stopped looking" in watch.now()["problems"][0]["text"]


def test_a_business_without_a_new_backup_is_noticed(watch, monkeypatch):
    for made_at in (NOW - timedelta(days=3), None):
        newest = SimpleNamespace(made_at=made_at) if made_at else None
        monkeypatch.setattr("cardlot.services.how_it_goes.backups.newest_good", lambda _folder, newest=newest: newest)
        assert texts(watch) == [f"Business {number} has no backup of the last 2 days." for number in (1, 2)]


def test_only_the_watcher_may_ask(tmp_path, two):  # noqa: F811
    for folder, password in (("with", PASSWORD), ("without", "")):
        (tmp_path / folder).mkdir()
        settings = DeskSettings(ADDRESS, None, watch_password=password)
        browser = TestClient(create_desk(tmp_path / folder, two.server, settings), base_url=ADDRESS)
        for given, status in ((f"Bearer {PASSWORD}", 200 if password else 404), ("Bearer ", 404), ("Bearer é", 404)):
            answer = browser.get("/api/watch", headers={"Authorization": given.encode()})
            assert answer.status_code == status
        assert browser.get("/api/watch").status_code == 404


def test_a_short_password_is_refused(monkeypatch):
    monkeypatch.setenv("CARDLOT_WATCH_PASSWORD", "TEST short")
    with pytest.raises(ValueError, match="at least 32"):
        load_desk_settings()


def test_our_own_list_helps_without_telling_what_a_business_does(two, watch):  # noqa: F811
    with session_scope(two.server.apps[1].state.session_factory) as session:
        session.add(Card(serial="TEST-1", description=SECRET))
    said = in_words(two.app.state.businesses, two.server, two.versions)
    alpha, beta = said.split("\n\n")
    assert "TEST Alpha" in alpha and "a first card" in beta and "a first card" not in alpha
    assert "still to do: a chart of accounts" in alpha and "Broken:       nothing" in alpha
    assert "Jordan" not in said
