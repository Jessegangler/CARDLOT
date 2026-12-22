"""Scan card: the route with a stand-in reader, and the reader against a stand-in for the Claude API."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from conftest import sign_in

from cardlot.card_reader import CardReader, CardReaderError, CardReading, Scan
from cardlot.config import load_settings

URL = "/api/inventory/card-scans"
JPEG = b"\xff\xd8\xffTEST"
READING = {
    "player": "Sam Testman",
    "sport": "Hockey",
    "year": "2025-26",
    "manufacturer": "TEST",
    "set_name": "Chrome",
    "card_number": "88",
    "insert_name": "",
    "variation": "Refractor",
    "team": "TEST team",
    "print_run": "20/25",
    "is_rookie": True,
    "is_autographed": False,
    "is_relic": False,
    "grader": "",
    "grade": "",
    "cert_number": "",
    "unsure": ["variation"],
}


class FakeReader:
    def __init__(self):
        self.scans = []

    def read(self, scans):
        self.scans = scans
        return CardReading(**READING)


def test_a_scan_is_read_and_nothing_is_saved(client):
    headers = sign_in(client, "test-approver")
    client.app.state.card_reader = reader = FakeReader()
    files = {"front": ("front.jpg", JPEG), "back": ("back.png", b"\x89PNG\r\n\x1a\nTEST")}
    answer = client.post(URL, files=files, headers=headers)
    assert answer.status_code == 200 and answer.json() == READING
    assert [scan.content_type for scan in reader.scans] == ["image/jpeg", "image/png"]
    assert client.get("/api/inventory/contents", headers=headers).json()["cards"] == 0


def test_scans_that_cannot_be_read_are_refused(client):
    headers = sign_in(client, "test-approver")
    front = {"front": ("front.jpg", JPEG)}
    refused = client.post(URL, files=front, headers=headers)
    assert refused.status_code == 400 and "not switched on" in refused.json()["detail"]

    client.app.state.card_reader = FakeReader()
    assert client.post(URL, files={"front": ("scan.pdf", b"%PDF")}, headers=headers).status_code == 400
    too_big = {"front": ("front.jpg", JPEG + bytes(3 * 1024 * 1024))}
    assert "larger than 3 MB" in client.post(URL, files=too_big, headers=headers).json()["detail"]
    assert client.post(URL, files=front, headers=sign_in(client, "test-accountant")).status_code == 403


def test_the_reader_is_off_without_a_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    assert load_settings().card_reader is None
    monkeypatch.setenv("ANTHROPIC_API_KEY", "TEST-key")
    assert load_settings().card_reader is not None


@pytest.fixture
def claude():
    """A stand-in for the Claude API. ``status`` and ``answer`` are what it says next; ``asked`` is what it was sent."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            server = self.server
            server.asked = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            body = json.dumps(server.answer).encode()
            self.send_response(server.status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


def message(text, stop_reason="end_turn"):
    return {
        "id": "msg_TEST",
        "type": "message",
        "role": "assistant",
        "model": "TEST",
        "content": [{"type": "text", "text": text}],
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {"input_tokens": 1, "output_tokens": 1},
    }


def read(claude, status, answer):
    claude.status, claude.answer = status, answer
    reader = CardReader("TEST-key", base_url=f"http://127.0.0.1:{claude.server_port}")
    return reader.read([Scan(JPEG, "image/jpeg"), Scan(JPEG, "image/jpeg")])


def test_the_reader_sends_both_sides_and_gets_the_details(claude):
    assert read(claude, 200, message(json.dumps(READING))).model_dump() == READING
    sent = claude.asked["messages"][0]["content"]
    assert [part["type"] for part in sent] == ["image", "image", "text"]
    assert claude.asked["output_config"]["format"]["type"] == "json_schema"


@pytest.mark.parametrize(
    ("status", "answer", "says"),
    [
        (200, message("not the form"), "could not be read"),
        (200, message(json.dumps(READING), stop_reason="refusal"), "could not be read"),
        (401, {"type": "error", "error": {"type": "authentication_error", "message": "TEST"}}, "key was refused"),
        (400, {"type": "error", "error": {"type": "invalid_request_error", "message": "TEST"}}, "refused the scan"),
    ],
)
def test_the_reader_says_what_went_wrong(claude, status, answer, says):
    with pytest.raises(CardReaderError, match=says):
        read(claude, status, answer)
