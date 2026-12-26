"""Is a newer CARDLOT ready? (#257). GitHub is pretend here."""

import urllib.error
from types import SimpleNamespace

from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.services.updates import UpdateChecker, Version

OLD = Version("a" * 40, "2026-12-20T10:00:00Z")
HEAD = {"sha": "b" * 40, "commit": {"committer": {"date": "2026-12-22T15:00:00Z"}}}
COMPARE = {
    "ahead_by": 2,
    "commits": [
        {"commit": {"message": "TEST first change (#1)\n\nmore words"}},
        {"commit": {"message": "TEST second change (#2)"}},
    ],
}


def pretend(answers):
    asked = []

    def fetch(path):
        asked.append(path)
        answer = answers[path.split("/")[3]]
        if isinstance(answer, Exception):
            raise answer
        return answer

    fetch.asked = asked
    return fetch


def test_on_a_server_nobody_is_told_to_update(tmp_path):
    def never():
        raise AssertionError("GitHub was asked")

    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", update_checker=SimpleNamespace(news=never), online=True)
    shown = TestClient(app).get("/api/version").json()
    assert (shown["newer"], shown["newest"]) == (False, None)


def test_a_newer_version_is_named_with_what_changed_newest_first():
    fetch = pretend({"commits": HEAD, "compare": COMPARE})
    news = UpdateChecker(fetch, lambda: OLD).news()
    assert news.newer and news.newest.commit == "b" * 40 and news.running == OLD
    assert news.changes == ["TEST second change (#2)", "TEST first change (#1)"]
    assert fetch.asked[0] == "repos/Jessegangler/CARDLOT/commits/claude/restructure-app"


def test_up_to_date_and_offline_say_nothing_new():
    same = UpdateChecker(pretend({"commits": {**HEAD, "sha": OLD.commit}}), lambda: OLD).news()
    assert not same.newer and same.changes == []
    offline = UpdateChecker(pretend({"commits": urllib.error.URLError("TEST offline")}), lambda: OLD).news()
    assert (offline.newer, offline.newest, offline.running) == (False, None, OLD)


def test_github_is_asked_at_most_once_an_hour():
    fetch = pretend({"commits": HEAD, "compare": COMPARE})
    checker = UpdateChecker(fetch, lambda: OLD)
    checker.news()
    checker.news()
    assert len(fetch.asked) == 2  # one head, one compare


def test_the_version_over_http(tmp_path):
    checker = UpdateChecker(pretend({"commits": HEAD, "compare": COMPARE}), lambda: OLD)
    client = TestClient(create_app(f"sqlite:///{tmp_path / 'test.db'}", update_checker=checker))
    shown = client.get("/api/version").json()
    assert shown["newer"] and shown["running"]["date"] == OLD.date and len(shown["changes"]) == 2
