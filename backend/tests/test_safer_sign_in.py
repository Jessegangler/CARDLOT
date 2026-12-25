"""Safer sign-in (#438): waiting after wrong passwords, leaked passwords, and where you're signed in."""

import hashlib
from datetime import timedelta
from http.client import BadStatusLine, IncompleteRead

import pytest
from conftest import TEST_PASSWORD, THIS_PC, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.leaked_passwords import is_leaked
from cardlot.models import SignInTry
from cardlot.services.browser_names import name_of
from cardlot.services.sign_in_tries import (
    COUNTED_FOR,
    FREE_TRIES_PER_ADDRESS,
    FREE_TRIES_PER_LOGIN,
    FREE_TRIES_PER_LOGIN_AND_ADDRESS,
    MAX_WAIT,
)

NEW_PASSWORD = "a-new-password-456"
WINDOWS_CHROME = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36"
)


@pytest.fixture
def quick_hashes(monkeypatch):
    """Dozens of tries in one test: compare the passwords without the slow hash."""
    monkeypatch.setattr("cardlot.services.auth.verify_password", lambda password, _hash: password == TEST_PASSWORD)


def from_address(client, address):
    return TestClient(client.app, base_url=THIS_PC, client=(address, 50000))


def try_password(client, password, username="test-approver"):
    return client.post("/api/auth/sign-in", json={"username": username, "password": password})


def wrong_tries(client, count, username="test-approver"):
    return [try_password(client, "not-the-password", username).status_code for _ in range(count)]


def let_time_pass(client, how_long):
    with session_scope(client.app.state.session_factory) as session:
        for attempt in session.scalars(select(SignInTry)):
            attempt.at -= how_long


def test_too_many_wrong_passwords_have_to_wait_and_longer_each_time(client, quick_hashes):
    assert wrong_tries(client, FREE_TRIES_PER_LOGIN_AND_ADDRESS) == [401] * FREE_TRIES_PER_LOGIN_AND_ADDRESS
    refused = try_password(client, TEST_PASSWORD)
    assert refused.status_code == 429  # also the right one, or guessing would go on
    assert refused.json()["detail"] == "Too many wrong passwords. Wait 1 minute, then try again."

    let_time_pass(client, timedelta(minutes=1))
    assert wrong_tries(client, 1) == [401]
    assert "Wait 2 minutes" in try_password(client, TEST_PASSWORD).json()["detail"]

    let_time_pass(client, timedelta(minutes=2))
    assert try_password(client, TEST_PASSWORD).status_code == 200
    assert wrong_tries(client, 1) == [401]  # getting in starts the count again
    assert try_password(client, TEST_PASSWORD).status_code == 200


def test_a_login_that_does_not_exist_answers_the_same(client, quick_hashes):
    for username in ("test-approver", "nobody"):
        assert wrong_tries(client, FREE_TRIES_PER_LOGIN_AND_ADDRESS + 1, username)[-2:] == [401, 429]


def test_a_stranger_cannot_lock_someone_out(client, quick_hashes):
    home = from_address(client, "203.0.113.5")
    assert try_password(home, TEST_PASSWORD).status_code == 200
    for number in range(FREE_TRIES_PER_LOGIN):
        assert wrong_tries(from_address(client, f"198.51.100.{number}"), 1) == [401]

    assert try_password(from_address(client, "192.0.2.77"), TEST_PASSWORD).status_code == 429  # a new place waits
    assert try_password(home, TEST_PASSWORD).status_code == 200  # the usual place doesn't
    assert try_password(from_address(client, "192.0.2.77"), TEST_PASSWORD, "test-accountant").status_code == 200


def test_one_address_trying_every_login_has_to_wait(client, quick_hashes):
    stranger = from_address(client, "198.51.100.9")
    for number in range(FREE_TRIES_PER_ADDRESS):
        assert wrong_tries(stranger, 1, f"someone-{number}") == [401]
    assert wrong_tries(stranger, 1, "test-approver") == [429]


def test_a_new_ipv6_address_from_the_same_home_does_not_start_again(client, quick_hashes):
    for number in range(FREE_TRIES_PER_LOGIN_AND_ADDRESS):
        wrong_tries(from_address(client, f"2001:db8:1:2::{number + 1}"), 1)
    assert wrong_tries(from_address(client, "2001:db8:1:2::ffff"), 1) == [429]
    assert wrong_tries(from_address(client, "2001:db8:1:3::1"), 1) == [401]


def test_the_wait_has_an_end_and_old_tries_are_forgotten(client, quick_hashes):
    for _ in range(FREE_TRIES_PER_LOGIN_AND_ADDRESS + 8):
        wrong_tries(client, 1)
        let_time_pass(client, MAX_WAIT)
    assert try_password(client, TEST_PASSWORD).status_code == 200
    wrong_tries(client, FREE_TRIES_PER_LOGIN_AND_ADDRESS)
    let_time_pass(client, COUNTED_FOR)
    assert wrong_tries(client, 1) == [401]


def test_a_browser_left_open_cannot_be_used_to_guess_the_password(client, quick_hashes):
    headers = sign_in(client, "test-approver")
    wrong = {"current_password": "not-the-password", "new_password": NEW_PASSWORD}
    for _ in range(FREE_TRIES_PER_LOGIN_AND_ADDRESS):
        assert client.post("/api/auth/change-password", json=wrong, headers=headers).status_code == 400
    assert client.post("/api/auth/change-password", json=wrong, headers=headers).status_code == 429
    assert client.get("/api/auth/me", headers=headers).status_code == 200


def test_the_leaked_list_gets_five_characters_and_never_the_password():
    digest = hashlib.sha1(NEW_PASSWORD.encode()).hexdigest().upper()
    asked = []

    def fetch(prefix):
        asked.append(prefix)
        return f"{'0' * 35}:4\r\n{digest[5:]}:12\r\n"

    assert is_leaked(NEW_PASSWORD, fetch)
    assert asked == [digest[:5]]
    assert not is_leaked(NEW_PASSWORD, lambda _prefix: f"{digest[5:]}:0")  # padding, not a leak


@pytest.mark.parametrize("problem", [OSError(), IncompleteRead(b""), BadStatusLine("")])
def test_without_a_usable_answer_a_new_password_is_still_accepted(problem):
    def fails(_prefix):
        raise problem

    assert not is_leaked(NEW_PASSWORD, fails)


def test_a_leaked_or_short_new_password_is_refused_and_the_old_one_stays(client):
    headers = sign_in(client, "test-approver")
    client.app.state.leaked_password_check = lambda password: password == NEW_PASSWORD
    for refused in (NEW_PASSWORD, "14-characters-"):
        body = {"current_password": TEST_PASSWORD, "new_password": refused}
        assert client.post("/api/auth/change-password", json=body, headers=headers).status_code == 400
    assert try_password(client, TEST_PASSWORD).status_code == 200


def test_where_you_are_signed_in_shows_only_yours_and_the_others_can_be_ended(client):
    other = sign_in(client, "test-approver")
    accountant = sign_in(client, "test-accountant")
    client.headers["User-Agent"] = WINDOWS_CHROME
    here = sign_in(client, "test-approver")

    listed = client.get("/api/auth/sessions", headers=here).json()
    assert [(row["browser"], row["address"], row["this_one"]) for row in listed] == [
        ("Chrome on Windows", "127.0.0.1", True),
        ("Unknown browser", "127.0.0.1", False),
    ]
    assert listed[0]["started_at"]
    assert not any("token" in key for key in listed[0])

    assert client.post("/api/auth/sign-out-others", headers=here).json() == {"signed_out": 1}
    assert client.get("/api/auth/me", headers=other).status_code == 401
    assert client.get("/api/auth/me", headers=here).status_code == 200
    assert client.get("/api/auth/me", headers=accountant).status_code == 200


@pytest.mark.parametrize(
    ("user_agent", "name"),
    [
        (WINDOWS_CHROME + " Edg/143.0", "Edge on Windows"),
        ("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile Safari/604.1", "Safari on iPhone"),
        ("", "Unknown browser"),
    ],
)
def test_browser_names(user_agent, name):
    assert name_of(user_agent) == name
