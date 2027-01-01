"""PlaidClient over real HTTP, against a small local server that answers like Plaid."""

import json
import threading
from datetime import UTC, date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from cardlot.plaid import CONNECTION_FAILED, MAX_HISTORY_DAYS, SIGN_IN_REQUIRED, PlaidClient, PlaidError


@pytest.fixture
def plaid_server():
    """``server.answer`` is what it sends back; ``server.asked`` lists the (path, headers, body) it got."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            self.server.asked.append((self.path, self.headers, body))
            status, answer = self.server.answer
            self.send_response(status)
            self.end_headers()
            self.wfile.write(answer.encode())

        def log_message(self, *_args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.asked = []
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture
def client(plaid_server):
    return PlaidClient("TEST-id", "TEST-secret", "sandbox", f"http://127.0.0.1:{plaid_server.server_port}")


def test_first_connection_asks_for_history_and_a_repair_does_not(client, plaid_server):
    plaid_server.answer = (200, json.dumps({"link_token": "TEST-link", "hosted_link_url": "https://bank.test"}))

    page = client.create_link_page(1, None, date.today() - timedelta(days=5000))
    client.create_link_page(1, "TEST-access", date.today())

    assert (page.link_token, page.url) == ("TEST-link", "https://bank.test")
    (path, headers, first), (_, _, repair) = plaid_server.asked
    assert path == "/link/token/create" and headers["PLAID-SECRET"] == "TEST-secret"
    assert first["transactions"] == {"days_requested": MAX_HISTORY_DAYS}
    assert repair["access_token"] == "TEST-access" and "products" not in repair


def test_says_when_plaid_last_reached_the_bank(client, plaid_server):
    read = {"last_successful_update": "2026-12-20T08:30:00Z", "last_failed_update": None}
    plaid_server.answer = (200, json.dumps({"item": {}, "status": {"transactions": read}}))
    assert client.bank_last_read_at("TEST-access") == datetime(2026, 12, 20, 8, 30, tzinfo=UTC)
    for nothing_yet in (None, {"transactions": None}, {"transactions": {"last_successful_update": None}}):
        plaid_server.answer = (200, json.dumps({"item": {}, "status": nothing_yet}))
        assert client.bank_last_read_at("TEST-access") is None


def test_refusals_carry_plaids_code_and_a_plain_reason(client, plaid_server):
    plaid_server.answer = (400, json.dumps({"error_code": SIGN_IN_REQUIRED, "error_message": "TEST"}))
    with pytest.raises(PlaidError, match="sign in again") as refused:
        client.accounts("TEST-access")
    assert refused.value.code == SIGN_IN_REQUIRED

    plaid_server.answer = (502, "<html>not json</html>")
    with pytest.raises(PlaidError, match="HTTP_502"):
        client.accounts("TEST-access")


def test_someone_who_only_signs_in_never_hears_of_cardlots_keys(client, plaid_server):
    words = "invalid client_id or secret provided"
    plaid_server.answer = (400, json.dumps({"error_code": "INVALID_API_KEYS", "error_message": words}))
    with pytest.raises(PlaidError) as refused:
        client.accounts("TEST-access")
    assert refused.value.code == "INVALID_API_KEYS" and "client_id" not in str(refused.value)


def test_an_unreachable_plaid_is_explained():
    unreachable = PlaidClient("TEST-id", "TEST-secret", "sandbox", "http://127.0.0.1:1")
    with pytest.raises(PlaidError, match="Could not reach") as failed:
        unreachable.accounts("TEST-access")
    assert failed.value.code == CONNECTION_FAILED
