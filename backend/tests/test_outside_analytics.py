"""Performance > Marketing: the eBay, Whatnot and YouTube figures, against a local server that answers like them."""

import json
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from conftest import TEST_PASSWORD, sign_in
from fastapi.testclient import TestClient

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.ebay import SCOPE_ANALYTICS, SELLER_SCOPES, EbayAddresses, EbayClient
from cardlot.marketing_sources import WhatnotClient, YouTubeClient
from cardlot.models import EbayConnection, Role
from cardlot.services import token_cipher
from cardlot.services.auth import create_user
from cardlot.services.ebay_account import TOKEN_KEY_PURPOSE

TOKEN_PATH = "/identity/v1/oauth2/token"
TRAFFIC_PATH = "/sell/analytics/v1/traffic_report"
NOT_CONNECTED = {"state": "not_connected", "error": "", "figures": {}, "show_title": "", "show_date": ""}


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


def test_ebay_adds_up_the_days_and_works_out_the_click_through(tmp_path, server):
    server.answers[TRAFFIC_PATH] = (200, traffic((1000, 600, 9), (500, 200, 3), (None, None, None)))
    client = ebay_client(tmp_path, server)
    assert ask(client, "ebay")["figures"] == {"impressions": 1500, "click_through_percent": 1.5}
    token_form = server.asked[0][3]
    assert token_form["scope"] == [SCOPE_ANALYTICS]
    _, query, headers, _ = server.asked[1]
    assert query["dimension"] == ["DAY"] and query["filter"][0].startswith("marketplace_ids:{EBAY_US},date_range:[20")
    assert headers["Authorization"] == "Bearer TEST-token"


def test_ebay_with_no_traffic_has_no_click_through(tmp_path, server):
    server.answers[TRAFFIC_PATH] = (200, {"header": {"metrics": []}, "records": []})
    assert ask(ebay_client(tmp_path, server), "ebay")["figures"] == {"impressions": 0, "click_through_percent": None}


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


def whatnot_client(tmp_path, server, analytics):
    shows = [
        {"id": show_id, "title": f"TEST {show_id}", "scheduled_start_at": "2026-12-14T00:00:00Z"}
        for show_id in analytics
    ]
    server.answers["/shows"] = (200, {"data": shows, "next_cursor": None})
    for show_id, viewers in analytics.items():
        server.answers[f"/analytics/shows/{show_id}"] = (200, {"distinct_viewers_count": viewers})
    return app_client(tmp_path, whatnot_api=WhatnotClient("TEST-token", server.base))


def test_whatnot_counts_the_latest_show_that_has_figures(tmp_path, server):
    client = whatnot_client(tmp_path, server, {"rehearsal": None, "latest": 0, "older": 90})
    answer = ask(client, "whatnot")
    assert (answer["figures"], answer["show_title"]) == ({"viewers": 0}, "TEST latest")
    assert answer["show_date"] == "2026-12-14T00:00:00Z"
    _, query, headers, _ = server.asked[0]
    assert query["status"] == ["ended"] and headers["Authorization"] == "Bearer TEST-token"


def test_whatnot_without_a_show_yet(tmp_path, server):
    answer = ask(whatnot_client(tmp_path, server, {}), "whatnot")
    assert (answer["state"], answer["figures"]) == ("ready", {"viewers": None})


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
        ((500, []), "YouTube refused: error 500"),
        ((200, {"items": []}), "no channel called @testman"),
    ],
)
def test_youtube_problems_are_explained_and_tried_again(tmp_path, server, answer, reason):
    client = youtube_client(tmp_path, server, answer)
    failed = ask(client, "youtube")
    assert failed["state"] == "error" and reason in failed["error"]
    server.answers["/channels"] = (200, {"items": [{"statistics": {"viewCount": "1", "subscriberCount": "2"}}]})
    assert ask(client, "youtube")["state"] == "ready"


def test_no_internet(tmp_path):
    client = app_client(tmp_path, whatnot_api=WhatnotClient("TEST-token", "http://127.0.0.1:1"))
    assert "Could not reach Whatnot" in ask(client, "whatnot")["error"]
