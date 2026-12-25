""" "Type your password again" before something risky, and an email after a sign-in from a new device (#438)."""

import pytest
from conftest import TEST_PASSWORD, session_of, sign_in
from sqlalchemy import select
from test_forgot_password import EMAIL, PretendMailer, save_email

from cardlot.db import session_scope
from cardlot.deps import ASKS_PASSWORD_AGAIN
from cardlot.models import AuthToken, KnownDevice
from cardlot.permissions import ROUTE_PERMISSIONS
from cardlot.services.auth import PASSWORD_COUNTS_FOR

AGAIN = "/api/auth/password-again"
ROLE = {"name": "TEST role", "based_on": "accountant", "permissions": []}


def ten_minutes_later(client):
    with session_scope(client.app.state.session_factory) as session:
        for found in session.scalars(select(AuthToken)):
            found.started_at -= PASSWORD_COUNTS_FOR
            if found.password_at:
                found.password_at -= PASSWORD_COUNTS_FOR


def test_every_route_that_asks_exists():
    assert set(ROUTE_PERMISSIONS) >= ASKS_PASSWORD_AGAIN


def test_a_browser_left_open_has_to_type_it_again(client):
    headers, elsewhere = sign_in(client, "test-approver"), sign_in(client, "test-approver")

    def ask(who):
        return client.delete("/api/roles/999", headers=who).status_code

    assert ask(headers) == 404  # just signed in
    ten_minutes_later(client)
    assert ask(headers) == 428
    assert client.get("/api/roles", headers=headers).status_code == 200  # looking is fine

    assert client.post(AGAIN, json={"current_password": "wrong"}, headers=headers).status_code == 400
    assert ask(headers) == 428
    assert client.post(AGAIN, json={"current_password": TEST_PASSWORD}, headers=headers).status_code == 200
    assert ask(headers) == 404 and ask(elsewhere) == 428
    ten_minutes_later(client)
    assert ask(headers) == 428


def test_someone_without_the_permission_is_refused_not_asked(client):
    headers = sign_in(client, "test-accountant")
    ten_minutes_later(client)
    assert client.delete("/api/roles/999", headers=headers).status_code == 403


def test_nobody_is_asked_while_sign_in_is_off(client):
    client.app.state.sign_in_required = False
    headers = sign_in(client, "test-approver")
    ten_minutes_later(client)
    assert client.delete("/api/roles/999", headers=headers).status_code == 404


@pytest.fixture
def mailer(client):
    save_email(client, EMAIL)
    client.app.state.mailer = PretendMailer()
    client.cookies.clear()
    return client.app.state.mailer


def test_a_new_device_is_told_and_the_same_one_is_not(client, mailer):
    body = {"username": "test-approver", "password": TEST_PASSWORD}
    chrome = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36"}
    answer = client.post("/api/auth/sign-in", json=body, headers=chrome)
    device = answer.cookies["cardlot_session_device"]
    [(to, text)] = mailer.sent
    assert to == EMAIL and "new device (Chrome on Windows)" in text

    client.post("/api/auth/sign-out")
    client.post("/api/auth/sign-in", json=body)  # the browser still has its cookie
    assert len(mailer.sent) == 1
    with session_scope(client.app.state.session_factory) as session:
        assert device not in [found.token_hash for found in session.scalars(select(KnownDevice))]
    session_of(client, client.post("/api/auth/sign-in", json=body | {"username": "test-accountant"}))
    client.post("/api/auth/sign-in", json=body, cookies={"cardlot_session_device": "made-up"})
    assert len(mailer.sent) == 2


def test_the_very_first_device_is_no_news(client):
    client.app.state.mailer = PretendMailer()
    sign_in(client, "test-approver")
    assert client.app.state.mailer.sent == []
