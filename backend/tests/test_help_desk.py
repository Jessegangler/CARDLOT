"""Asking us something from inside CARDLOT (#452): exactly what is sent, and to whom."""

import pytest
from conftest import sign_in

from cardlot import __version__
from cardlot.config import load_settings
from cardlot.errors import TooManyTries
from cardlot.help_desk import DAY_SECONDS, HOUR_SECONDS, MAX_PER_DAY, MAX_PER_PERSON_PER_HOUR, HelpDesk, SendLimit

ASKED = {
    "kind": "question",
    "text": "TEST Where do I count the pile?",
    "answer_to": "test@example.com",
    "page": "inventory/low",
    "last_error": "POST /api/inventory/… answered 400",
}


class PretendMailer:
    works = True

    def __init__(self):
        self.sent = []

    def send_or_log(self, to, subject, text, reply_to=""):
        self.sent.append((to, subject, text, reply_to))
        return self.works


@pytest.fixture
def mailer(client):
    pretend = PretendMailer()
    client.app.state.help_desk = HelpDesk(pretend, "help@example.com", "2 business days")
    return pretend


def ask(client, **changed):
    return client.post("/api/help/ask", json=ASKED | changed, headers=sign_in(client, "test-accountant"))


def test_only_what_the_screen_shows_is_sent(client, mailer):
    assert ask(client).json() == {"sent": True}
    text = (
        "TEST Where do I count the pile?\n\nAnswer to: test@example.com\nPage: inventory/low\n"
        f"Version: {__version__}\nLast error: POST /api/inventory/… answered 400"
    )
    assert mailer.sent == [("help@example.com", "CARDLOT question", text, "test@example.com")]


@pytest.mark.parametrize(
    "changed",
    [
        {"last_error": "The card cost $40."},
        {"last_error": "GET /api/search?q=buyer answered 400"},
        {"last_error": "GET /api/team/test-name/color answered 400"},
        {"page": "events/shows/12"},
        {"answer_to": "test@example.com\nBcc: other@example.com"},
        {"answer_to": ""},
        {"text": "  "},
    ],
)
def test_anything_else_is_refused(client, mailer, changed):
    assert ask(client, **changed).status_code in (400, 422)
    assert mailer.sent == []


def test_a_mail_that_did_not_go_out_is_never_called_sent(client, mailer):
    mailer.works = False
    assert ask(client).status_code == 400


def test_it_is_off_without_a_mail_service_or_an_address(client, monkeypatch, tmp_path):
    assert client.get("/api/help", headers=sign_in(client, "test-accountant")).json()["can_ask"] is False
    assert ask(client).status_code == 400

    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARDLOT_HELP_EMAIL", "help@example.com")
    assert load_settings().help_desk is None
    for name in ("HOST", "USERNAME", "PASSWORD", "FROM"):
        monkeypatch.setenv(f"CARDLOT_MAIL_{name}", "test")
    assert load_settings().help_desk.email == "help@example.com"
    monkeypatch.setenv("CARDLOT_PRACTICE_COPY", "on")
    assert load_settings().help_desk is None


def test_one_person_can_only_send_a_few_an_hour(client, mailer):
    assert ask(client, text=" ").status_code == 400  # not sent, so not counted
    answers = [ask(client).status_code for _ in range(MAX_PER_PERSON_PER_HOUR + 1)]
    assert answers == [200] * MAX_PER_PERSON_PER_HOUR + [429]
    assert len(mailer.sent) == MAX_PER_PERSON_PER_HOUR
    other = client.post("/api/help/ask", json=ASKED, headers=sign_in(client, "test-approver"))
    assert other.status_code == 200


def test_the_limits_end_after_an_hour_and_a_day():
    now = [0.0]
    limit = SendLimit(clock=lambda: now[0])
    for _ in range(MAX_PER_PERSON_PER_HOUR):
        limit.count(1)
    with pytest.raises(TooManyTries, match="an hour"):
        limit.count(1)
    now[0] = HOUR_SECONDS
    limit.count(1)

    for person_id in range(2, 2 + MAX_PER_DAY - MAX_PER_PERSON_PER_HOUR - 1):
        limit.count(person_id)
    with pytest.raises(TooManyTries, match="today"):
        limit.count(999)
    now[0] = DAY_SECONDS
    limit.count(999)
