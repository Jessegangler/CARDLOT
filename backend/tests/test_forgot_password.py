"""A forgotten password (#438): the link by email, and every way to misuse it."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import PasswordLink
from cardlot.services.password_links import MAX_PER_HOUR, PAGE, WORKS_FOR

EMAIL = "test-approver@example.com"
NEW_PASSWORD = "a-new-password-456"


class PretendMailer:
    def __init__(self):
        self.sent = []

    def send_or_log(self, to, subject, text):
        self.sent.append((to, text))

    def newest_token(self):
        return next(text for _to, text in reversed(self.sent) if PAGE in text).split(PAGE)[1].split()[0]


@pytest.fixture
def mailer(client):
    client.app.state.mailer = PretendMailer()
    client.app.state.address = "https://cards.example.com"
    saved = save_email(client, EMAIL)
    assert saved.json() == {"email": EMAIL}
    return client.app.state.mailer


def save_email(client, email, password=TEST_PASSWORD, username="test-approver"):
    body = {"email": email, "current_password": password}
    return client.put("/api/auth/email", json=body, headers=sign_in(client, username))


def forgot(client, email=EMAIL):
    return client.post("/api/auth/forgot-password", json={"email": email})


def pick(client, token, password=NEW_PASSWORD):
    return client.post("/api/auth/new-password", json={"token": token, "new_password": password})


def can_sign_in(client, password):
    body = {"username": "test-approver", "password": password}
    return client.post("/api/auth/sign-in", json=body).status_code == 200


def test_the_link_sets_a_new_password_once_and_signs_out_everywhere(client, mailer):
    signed_in, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    # Whatever address the browser claims to visit, the link goes to our own.
    client.post("/api/auth/forgot-password", json={"email": EMAIL.upper()}, headers={"Host": "evil.example.com"})
    assert (EMAIL, True) in [(to, f"https://cards.example.com{PAGE}" in text) for to, text in mailer.sent]
    token = mailer.newest_token()

    assert pick(client, token, "too short").status_code == 400  # and the link still works
    assert pick(client, token).status_code == 200
    assert can_sign_in(client, NEW_PASSWORD) and not can_sign_in(client, TEST_PASSWORD)
    assert client.get("/api/auth/me", headers=signed_in).status_code == 401
    assert client.get("/api/auth/me", headers=accountant).status_code == 200
    assert pick(client, token, "another-password-789").status_code == 400


def test_the_answer_never_tells_whether_an_address_has_a_login(client, mailer):
    known, unknown = forgot(client), forgot(client, "nobody@example.com")
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json())
    assert forgot(client, "").json() == known.json()  # the accountant has no address, and gets nothing
    assert len(mailer.sent) == 1


def test_an_old_or_made_up_link_and_one_beside_a_used_link_are_refused(client, mailer):
    forgot(client)
    first = mailer.newest_token()
    forgot(client)
    assert pick(client, "made-up").status_code == 400
    assert pick(client, mailer.newest_token()).status_code == 200
    assert pick(client, first).status_code == 400

    forgot(client)
    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(PasswordLink)).one().made_at -= WORKS_FOR
    assert pick(client, mailer.newest_token()).status_code == 400


def test_a_mailbox_is_not_flooded_and_the_database_holds_no_link(client, mailer):
    for _ in range(MAX_PER_HOUR + 2):
        assert forgot(client).status_code == 200
    assert len(mailer.sent) == MAX_PER_HOUR
    with session_scope(client.app.state.session_factory) as session:
        assert mailer.newest_token() not in [link.token_hash for link in session.scalars(select(PasswordLink))]


def test_the_email_address_needs_the_password_and_is_nobody_elses(client, mailer):
    assert save_email(client, "stranger@example.com", password="not-the-password").status_code == 400
    assert save_email(client, EMAIL, username="test-accountant").status_code == 400
    assert save_email(client, "a@example.com\nBcc: b@example.com").status_code == 400
    forgot(client)
    link = mailer.newest_token()
    save_email(client, "new@example.com")  # a link sent to the old address stops working
    assert pick(client, link).status_code == 400
    assert mailer.sent[-1][0] == EMAIL and "email address was changed" in mailer.sent[-1][1]  # the old one hears of it


def test_changing_the_password_cancels_unused_links_and_says_so_by_email(client, mailer):
    forgot(client)
    link = mailer.newest_token()
    body = {"current_password": TEST_PASSWORD, "new_password": NEW_PASSWORD}
    assert client.post("/api/auth/change-password", json=body, headers=sign_in(client, "test-approver")).json()
    assert mailer.sent[-1][0] == EMAIL and "password was changed" in mailer.sent[-1][1]
    assert pick(client, link, "another-password-789").status_code == 400


def test_without_a_mail_service_it_says_so(client):
    refused = forgot(client)
    assert refused.status_code == 400 and "can't send email yet" in refused.json()["detail"]
