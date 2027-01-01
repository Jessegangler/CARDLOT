"""Performance > Marketing: the eBay, Whatnot and YouTube figures, against a local server that answers like them."""

import json
import threading
import urllib.parse
from datetime import UTC, date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from conftest import TEST_PASSWORD, sign_in
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.ebay import SCOPE_ANALYTICS, SELLER_SCOPES, EbayAddresses, EbayClient
from cardlot.marketing_sources import WhatnotClient, YouTubeClient
from cardlot.models import Card, CardStatus, EbayConnection, Role
from cardlot.services import token_cipher
from cardlot.services.auth import create_user
from cardlot.services.ebay_account import TOKEN_KEY_PURPOSE

TOKEN_PATH = "/identity/v1/oauth2/token"
TRAFFIC_PATH = "/sell/analytics/v1/traffic_report"
NOT_CONNECTED = {
    "state": "not_connected",
    "error": "",
    "figures": {},
    "show_title": "",
    "show_date": "",
    "read_at": "",
    "passes_by_itself": False,
}


@pytest.fixture
def server():
    """``server.answers`` maps a path to (status, body); ``server.asked`` lists (path, query, headers, body)."""

    class Handler(BaseHTTPRequestHandler):
        def answer(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
            path, _, query = self.path.partition("?")
            self.server.asked.append((path, urllib.parse.parse_qs(query), self.headers, urllib.parse.parse_qs(body)))
            status, answer = self.server.answers.get(path, (404, {}))
            self.send_response(status)
            self.end_headers()
            self.wfile.write(json.dumps(answer).encode())

        do_GET = do_POST = answer

        def log_message(self, *_args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.asked = []
    server.answers = {TOKEN_PATH: (200, {"access_token": "TEST-token", "expires_in": 7200})}
    server.base = f"http://127.0.0.1:{server.server_port}"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


def app_client(tmp_path, **sources):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", **sources)
    with session_scope(app.state.session_factory) as session:
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
    client = TestClient(app)
    client.headers = sign_in(client, "test-approver")
    return client


def ebay_client(tmp_path, server, environment="production"):
    addresses = EbayAddresses(server.base, server.base, "https://ebay.test/authorize", "https://ebay.test/")
    ebay = EbayClient("TEST-id", "TEST-secret", "TEST-redirect", environment, addresses)
    client = app_client(tmp_path, ebay=ebay)
    with session_scope(client.app.state.session_factory) as session:
        encrypted = token_cipher.encrypt(TOKEN_KEY_PURPOSE, "TEST-secret", "TEST-refresh")
        session.add(EbayConnection(environment=environment, refresh_token_encrypted=encrypted))
    return client


def ask(client, source):
    response = client.get(f"/api/performance/outside-analytics/{source}")
    assert response.status_code == 200, response.text
    return response.json()


def traffic(*days):
    keys = (
        "TOTAL_IMPRESSION_TOTAL",
        "LISTING_IMPRESSION_SEARCH_RESULTS_PAGE",
        "LISTING_VIEWS_SOURCE_SEARCH_RESULTS_PAGE",
    )
    values = [[{"value": value, "applicable": value is not None} for value in day] for day in days]
    return {"header": {"metrics": [{"key": key} for key in keys]}, "records": [{"metricValues": day} for day in values]}


def test_nothing_connected(tmp_path):
    client = app_client(tmp_path)
    for source in ("ebay", "whatnot", "youtube"):
        assert ask(client, source) == NOT_CONNECTED
    assert client.get("/api/performance/outside-analytics/myspace").status_code == 422
    client.headers = {}
    assert client.get("/api/performance/outside-analytics/ebay").status_code == 401


# eBay


def test_ebay_adds_up_the_days_with_no_click_through(tmp_path, server):
    server.answers[TRAFFIC_PATH] = (200, traffic((1000, 600, 9), (500, 200, 3), (None, None, None)))
    client = ebay_client(tmp_path, server)
    answer = ask(client, "ebay")
    assert answer["figures"] == {"impressions": 1500, "impressions_before": 1500, "impressions_90_days": 4500}
    assert answer["read_at"]
    token_form = server.asked[0][3]
    assert token_form["scope"] == [SCOPE_ANALYTICS]
    _, query, headers, _ = server.asked[1]
    assert query["dimension"] == ["DAY"] and query["filter"][0].startswith("marketplace_ids:{EBAY_US},date_range:[20")
    assert headers["Authorization"] == "Bearer TEST-token"
    # Three 30-day periods that touch but do not overlap, ending yesterday.
    ends = [date.today() - timedelta(days=days) for days in (1, 31, 61)]
    ranges = [f"[{end - timedelta(days=29):%Y%m%d}..{end:%Y%m%d}]" for end in ends]
    assert [query["filter"][0].split("date_range:")[1] for _, query, _, _ in server.asked[1:]] == ranges


def test_a_page_open_all_day_stays_well_under_ebays_100_calls(tmp_path, server, monkeypatch):
    """eBay allows 100 traffic-report calls a day (#275). The page asks every 5 minutes, for 24 hours."""
    clock = [1000.0]
    monkeypatch.setattr("cardlot.services.outside_analytics.time.monotonic", lambda: clock[0])
    client = ebay_client(tmp_path, server)
    server.answers[TRAFFIC_PATH] = (200, traffic((1000, 600, 9)))
    for _ in range(24 * 12):
        ask(client, "ebay")
        clock[0] += 5 * 60
    calls = [path for path, *_ in server.asked if path == TRAFFIC_PATH]
    assert len(calls) <= 15

    # The same when eBay answers with errors: a failed look is kept too.
    server.asked.clear()
    server.answers[TRAFFIC_PATH] = (500, {"errors": [{"errorId": 1, "message": "TEST down"}]})
    clock[0] += 7 * 60 * 60
    for _ in range(24 * 12):
        assert ask(client, "ebay")["state"] == "error"
        clock[0] += 5 * 60
    assert len([path for path, *_ in server.asked if path == TRAFFIC_PATH]) <= 30


def list_on_ebay(client, *item_ids):
    with session_scope(client.app.state.session_factory) as session:
        for number, item_id in enumerate(item_ids):
            card = Card(serial=f"TEST-{number}", description="TEST", cost_cents=0, status=CardStatus.LISTED)
            card.ebay_item_id, card.listed_date = item_id, date(2026, 1, 1) + timedelta(days=number)
            session.add(card)


def test_views_of_each_listing_are_asked_for_once_in_six_hours(tmp_path, server):
    """#395: 200 listings in a call, three calls at most, and only the listings that are up."""
    client = ebay_client(tmp_path, server)
    list_on_ebay(client, "", *(f"1{number:03}" for number in range(650)), "1649")
    records = [
        {"dimensionValues": [{"value": "1649"}], "metricValues": [{"value": 41, "applicable": True}]},
        {"dimensionValues": [{"value": "1648"}], "metricValues": [{"applicable": False}]},
    ]
    server.answers[TRAFFIC_PATH] = (200, {"records": records})
    for _ in range(3):
        answer = client.get("/api/performance/listing-views").json()
    assert (answer["state"], answer["views"], answer["left_out"]) == ("ready", {"1649": 41}, 50)
    yesterday = date.today() - timedelta(days=1)
    assert (answer["since"], answer["until"]) == (str(yesterday - timedelta(days=29)), str(yesterday))
    asked = [query for path, query, *_ in server.asked if path == TRAFFIC_PATH]
    assert len(asked) == 3 and {query["dimension"][0] for query in asked} == {"LISTING"}
    first = asked[0]["filter"][0].split("listing_ids:{")[1].split("}")[0].split("|")
    assert len(first) == 200 and first[0] == "1649"


def test_listings_without_views_yet_are_no_error_and_none_listed_asks_nothing(tmp_path, server):
    client = ebay_client(tmp_path, server)
    assert client.get("/api/performance/listing-views").json()["views"] == {}
    assert [path for path, *_ in server.asked if path == TRAFFIC_PATH] == []
    client.app.state.outside_analytics.forget_ebay()
    list_on_ebay(client, "1000")
    server.answers[TRAFFIC_PATH] = (400, {"errors": [{"errorId": 50030, "message": "TEST nothing found"}]})
    answer = client.get("/api/performance/listing-views").json()
    assert (answer["state"], answer["views"]) == ("ready", {})
    client.app.state.outside_analytics.forget_ebay()
    server.answers[TRAFFIC_PATH] = (500, {"errors": [{"errorId": 1, "message": "TEST down"}]})
    assert client.get("/api/performance/listing-views").json()["state"] == "error"


def test_an_older_ebay_sign_in_is_asked_to_connect_again(tmp_path, server):
    server.answers[TOKEN_PATH] = (400, {"error": "invalid_scope"})
    answer = ask(ebay_client(tmp_path, server), "ebay")
    assert answer["state"] == "error" and "Connect eBay again" in answer["error"]


def test_ebays_pretend_site_is_not_connected(tmp_path, server):
    assert ask(ebay_client(tmp_path, server, "sandbox"), "ebay") == NOT_CONNECTED


def test_signing_in_asks_for_analytics_but_listing_does_not_need_it(server):
    addresses = EbayAddresses(server.base, server.base, "https://ebay.test/authorize", "https://ebay.test/")
    ebay = EbayClient("TEST-id", "TEST-secret", "TEST-redirect", "production", addresses)
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(ebay.sign_in_url("TEST-state")).query)
    assert SCOPE_ANALYTICS in query["scope"][0].split()
    ebay.seller_token("TEST-refresh")
    assert server.asked[0][3]["scope"] == [" ".join(SELLER_SCOPES)]


# Whatnot


def days_ago(days):
    return (datetime.now(UTC) - timedelta(days=days)).isoformat()


def whatnot_client(tmp_path, server, *shows):
    """Each show is (name, days ago, viewers, impressions), latest first."""
    listed = [{"id": name, "title": f"TEST {name}", "scheduled_start_at": days_ago(days)} for name, days, _, _ in shows]
    server.answers["/shows"] = (200, {"data": listed, "next_cursor": None})
    for name, _, viewers, impressions in shows:
        figures = {"distinct_viewers_count": viewers, "show_impression_count": impressions}
        server.answers[f"/analytics/shows/{name}"] = (200, figures)
    return app_client(tmp_path, whatnot_api=WhatnotClient("TEST-token", server.base))


def test_whatnot_counts_the_latest_show_that_has_figures(tmp_path, server):
    shows = [("rehearsal", 1, None, None), ("latest", 3, 0, 900), ("older", 10, 90, 500), ("old", 100, 70, 7)]
    client = whatnot_client(tmp_path, server, *shows)
    answer = ask(client, "whatnot")
    assert answer["figures"] == {
        "viewers": 0,
        "impressions_last_show": 900,
        "impressions_show_before": 500,
        "impressions_90_days": 1400,
    }
    assert answer["show_title"] == "TEST latest" and answer["show_date"]
    _, query, headers, _ = server.asked[0]
    assert query["status"] == ["ended"] and headers["Authorization"] == "Bearer TEST-token"
    assert "/analytics/shows/old" not in [path for path, *_ in server.asked]


def test_whatnot_with_only_an_old_show(tmp_path, server):
    figures = ask(whatnot_client(tmp_path, server, ("old", 100, 70, 7)), "whatnot")["figures"]
    assert (figures["viewers"], figures["impressions_90_days"]) == (70, 0)
    assert figures["impressions_show_before"] is None


def test_whatnot_without_a_show_yet(tmp_path, server):
    answer = ask(whatnot_client(tmp_path, server), "whatnot")
    assert (answer["state"], answer["figures"]) == ("ready", {"viewers": None})


def test_whatnot_reads_the_next_page_of_shows(monkeypatch):
    pages = {"": {"data": [{"id": "1"}], "next_cursor": "TEST+2"}, "TEST+2": {"data": [{"id": "2"}]}}
    whatnot = WhatnotClient("TEST-token")

    def answer(path):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
        return pages[query.get("cursor", [""])[0]]

    monkeypatch.setattr(whatnot, "_get", answer)
    assert [show["id"] for show in whatnot.ended_shows()] == ["1", "2"]


# YouTube


def youtube_client(tmp_path, server, answer):
    server.answers["/channels"] = answer
    return app_client(tmp_path, youtube_api=YouTubeClient("TEST-key", "@testman", server.base))


def test_youtube_is_asked_once_and_the_key_stays_out_of_the_address(tmp_path, server):
    statistics = {"viewCount": "2590", "subscriberCount": "123", "hiddenSubscriberCount": False}
    client = youtube_client(tmp_path, server, (200, {"items": [{"statistics": statistics}]}))
    for _ in range(2):
        assert ask(client, "youtube")["figures"] == {"views": 2590, "subscribers": 123}
    [(_, query, headers, _)] = server.asked
    assert query == {"part": ["statistics"], "forHandle": ["@testman"]} and headers["X-Goog-Api-Key"] == "TEST-key"


def test_youtube_hidden_subscribers(tmp_path, server):
    statistics = {"viewCount": "5", "hiddenSubscriberCount": True}
    client = youtube_client(tmp_path, server, (200, {"items": [{"statistics": statistics}]}))
    assert ask(client, "youtube")["figures"] == {"views": 5, "subscribers": None}


@pytest.mark.parametrize(
    ("answer", "reason"),
    [
        ((400, {"error": {"message": "API key not valid."}}), "YouTube refused: API key not valid."),
        ((500, []), "YouTube isn't answering right now (error 500)"),
        ((400, []), "YouTube refused: error 400"),
        ((200, {"items": []}), "no channel called @testman"),
    ],
)
def test_youtube_problems_are_explained_and_tried_again(tmp_path, server, answer, reason, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr("cardlot.services.outside_analytics.time.monotonic", lambda: clock[0])
    client = youtube_client(tmp_path, server, answer)
    failed = ask(client, "youtube")
    assert failed["state"] == "error" and reason in failed["error"]
    server.answers["/channels"] = (200, {"items": [{"statistics": {"viewCount": "1", "subscriberCount": "2"}}]})
    clock[0] += 5 * 60 + 1  # a failed look is kept 5 minutes, so an open page can't ask over and over (#275)
    assert ask(client, "youtube")["state"] == "ready"


def test_no_internet(tmp_path):
    client = app_client(tmp_path, whatnot_api=WhatnotClient("TEST-token", "http://127.0.0.1:1"))
    assert "Could not reach Whatnot" in ask(client, "whatnot")["error"]
