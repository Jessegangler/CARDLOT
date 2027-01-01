"""CARDLOT's own eBay and Plaid keys, typed on the Connections page (#440): each is tried, used without a restart, and
never comes out again."""

import logging
from datetime import date
from types import SimpleNamespace

import pytest
from conftest import TEST_PASSWORD, THIS_PC, THIS_PC_ADDRESS, account_id, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_password_again import ten_minutes_later

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.ebay import CONNECTION_FAILED, EbayClient, EbayError
from cardlot.ebay_notices import NoticeReceiver
from cardlot.errors import BookkeepingError
from cardlot.models import BankConnection, EbayConnection, Notification, Role
from cardlot.own_keys import OwnKeys
from cardlot.plaid import LinkPage, PlaidError
from cardlot.services import ebay_health
from cardlot.services.auth import create_user
from cardlot.services.chart import add_recommended_accounts

APP_ID = "ExampleS-CardShop-PRD-1test-made-up"
OTHER_APP_ID = "ExampleS-Another-PRD-2test-made-up"
CERT_ID = "PRD-TEST-made-up-cert"
RU_NAME = "Example_Shop-ExampleS-CardSh-abcdefg"
PLAID_ID = "a" * 24
PLAID_SECRET = "b" * 30
NOTICES = {"address": "https://notices.test", "password": "TEST-password-of-at-least-32-characters"}


class StandInEbay(EbayClient):
    """Never reaches eBay. ``refuses`` is what it says to new keys."""

    refuses = None

    def check_keys(self):
        if self.refuses:
            raise self.refuses


class StandInPlaid:
    refuses = None

    def __init__(self, client_id, secret, environment):
        self.client_id, self.secret, self.environment = client_id, secret, environment

    def create_link_page(self, _user_id, _token, _since):
        if self.refuses:
            raise self.refuses
        return LinkPage("TEST-link", "https://bank.test/sign-in")


def start(tmp_path, monkeypatch, **more):
    """CARDLOT as it is after a start, with what was saved before in ``tmp_path``."""
    monkeypatch.setattr("cardlot.services.ebay_keys.EbayKeys.__init__.__defaults__", (StandInEbay,))
    monkeypatch.setattr("cardlot.services.plaid_keys.PlaidKeys.__init__.__defaults__", (StandInPlaid,))
    (tmp_path / "data").mkdir(exist_ok=True)
    settings = {"sign_in_required": False, "key_dir": tmp_path / "keys", **more}
    app = create_app(f"sqlite:///{tmp_path / 'data' / 'test.db'}", tmp_path / "data" / "files", **settings)
    return TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)


@pytest.fixture
def client(tmp_path, monkeypatch):
    client = start(tmp_path, monkeypatch)
    with session_scope(client.app.state.session_factory) as session:
        add_recommended_accounts(session)
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
        create_user(session, "test-accountant", TEST_PASSWORD, Role.ACCOUNTANT)
    client.headers = sign_in(client, "test-approver")
    return client


def give(client, what, key):
    return client.post(f"/api/connections/{what}", json={"key": key})


def type_ebay_keys(client, app_id=APP_ID, cert_id=CERT_ID):
    give(client, "ebay/app-id", f" {app_id}\n")
    give(client, "ebay/cert-id", cert_id)
    return give(client, "ebay/redirect-name", RU_NAME)


def type_plaid_keys(client):
    give(client, "bank/client-id", PLAID_ID)
    return give(client, "bank/secret", PLAID_SECRET)


def row_of(client, service):
    return next(row for row in client.get("/api/connections").json() if row["key"] == service)


def sign_in_to_ebay(client):
    with session_scope(client.app.state.session_factory) as session:
        session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))


def connect_bank(client):
    with session_scope(client.app.state.session_factory) as session:
        bank = BankConnection(account_id=account_id(session, "JLJCARDLOT LLC"), environment="production")
        bank.institution_name, bank.access_token_encrypted, bank.start_date = "Test Bank", "TEST", date(2026, 12, 1)
        session.add(bank)


def test_ebay_keys_count_at_once_and_after_a_restart(client, tmp_path, monkeypatch):
    assert (row_of(client, "ebay")["can_sign_in"], row_of(client, "ebay")["takes_keys"]) == (False, True)
    give(client, "ebay/app-id", APP_ID)
    assert give(client, "ebay/cert-id", CERT_ID).json()["can_sign_in"] is False  # not before all three are there
    row = type_ebay_keys(client).json()
    assert (row["can_sign_in"], row["state"], row["from_settings"]) == (True, "not_connected", False)
    assert client.get("/api/sabo/ebay").json()["environment"] == "production"
    page = client.post("/api/sabo/ebay/sign-in").json()["url"]
    assert page.startswith("https://auth.ebay.com/") and APP_ID in page and RU_NAME in page
    again = start(tmp_path, monkeypatch)
    again.headers = client.headers
    assert row_of(again, "ebay")["can_sign_in"] is True


def test_plaid_keys_count_at_once_and_after_a_restart(client, tmp_path, monkeypatch):
    assert type_plaid_keys(client).json()["can_sign_in"] is True
    assert client.get("/api/bookkeeping/bank-connections").json()["environment"] == "production"
    with session_scope(client.app.state.session_factory) as session:
        bank = account_id(session, "JLJCARDLOT LLC")
    link = client.post("/api/bookkeeping/bank-connections/link", json={"account_id": bank})
    assert link.json()["url"] == "https://bank.test/sign-in"
    again = start(tmp_path, monkeypatch)
    again.headers = client.headers
    assert row_of(again, "bank")["can_sign_in"] is True


def test_the_checks_go_on_with_the_new_keys(client, monkeypatch):
    looked, asked = [], []
    monkeypatch.setattr(
        "cardlot.services.ebay_orders.keep_checking", lambda _f, ebay, stop, _d: looked.append((ebay, stop))
    )
    monkeypatch.setattr("cardlot.outside_work.poll_banks", lambda _f, plaid, stop: asked.append((plaid, stop)))
    with client:
        type_ebay_keys(client)
        calls = client.app.state.ebay.limits
        give(client, "ebay/cert-id", "PRD-TEST-newer")
        type_plaid_keys(client)
        assert [ebay.client_secret for ebay, _ in looked] == [CERT_ID, "PRD-TEST-newer"]
        assert client.app.state.ebay.limits is calls  # the day's calls go on counting
        assert [stop.is_set() for _, stop in looked] == [True, False]
        assert [plaid and plaid.client_id for plaid, _ in asked] == [None, PLAID_ID]
        assert [stop.is_set() for _, stop in asked] == [True, False]
    assert looked[-1][1].is_set() and asked[-1][1].is_set()


def test_no_key_is_ever_to_be_read(client, tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(NoticeReceiver, "waiting", lambda _self, _after: [])
    answers = [type_ebay_keys(client).text, type_plaid_keys(client).text]
    answers.append(client.post("/api/connections/ebay-notices", json=NOTICES).text)
    answers += [client.get(f"/api/{page}").text for page in ("connections", "audit-log", "connections/ebay-notices")]
    secrets = (CERT_ID, PLAID_SECRET, NOTICES["password"])
    in_data = [path.read_bytes() for path in (tmp_path / "data").rglob("*") if path.is_file()]
    for secret in secrets:
        assert secret not in "".join(answers) + caplog.text
        assert all(secret.encode() not in content for content in in_data)


@pytest.mark.parametrize(
    ("what", "typed", "advice"),
    [
        ("ebay/app-id", CERT_ID, "looks like the Cert ID"),
        ("ebay/app-id", "01234567-89ab-cdef-0123-456789abcdef", "looks like the Dev ID"),
        ("ebay/app-id", "two words", "isn't the App ID"),
        ("ebay/cert-id", APP_ID, "looks like the App ID"),
        ("ebay/cert-id", "SBX-TEST", "two different boxes"),
        ("ebay/redirect-name", "https://example.com/accepted", "This is an address"),
        ("ebay/redirect-name", APP_ID, "one of the keys"),
        ("bank/client-id", PLAID_SECRET, "looks like the secret"),
        ("bank/secret", PLAID_ID, "looks like the “client_id”"),
        ("bank/secret", "two words", "more here than the secret"),
    ],
)
def test_the_wrong_thing_pasted_says_what_to_do(client, what, typed, advice):
    give(client, "ebay/app-id", APP_ID)
    refused = give(client, what, typed)
    assert refused.status_code == 400 and advice in refused.json()["detail"]


def test_keys_that_fail_leave_the_working_ones(client, monkeypatch):
    type_ebay_keys(client)
    type_plaid_keys(client)
    monkeypatch.setattr(StandInEbay, "refuses", EbayError(CONNECTION_FAILED, "TEST: no answer."))
    monkeypatch.setattr(StandInPlaid, "refuses", PlaidError("INVALID_API_KEYS", "TEST"))
    assert "no answer" in give(client, "ebay/cert-id", "PRD-TEST-other").json()["detail"]
    assert "not the “Sandbox” one" in give(client, "bank/secret", "c" * 30).json()["detail"]
    assert client.app.state.ebay.client_secret == CERT_ID and client.app.state.plaid.secret == PLAID_SECRET
    give(client, "ebay/app-id", OTHER_APP_ID)  # half of a new set
    assert client.app.state.ebay.client_id == APP_ID
    assert "Cert ID isn't saved yet" in give(client, "ebay/redirect-name", RU_NAME).json()["detail"]


def test_an_ebay_sign_in_is_never_lost_by_accident(client, tmp_path):
    type_ebay_keys(client)
    sign_in_to_ebay(client)
    assert row_of(client, "ebay")["unfinished"] is True  # no policies yet
    assert give(client, "ebay/cert-id", "PRD-TEST-newer").json()["state"] == "connected"
    assert "another App ID" in give(client, "ebay/app-id", OTHER_APP_ID).json()["detail"]
    assert "Press Disconnect first" in client.delete("/api/connections/ebay/keys").json()["detail"]
    gone = client.delete("/api/connections/ebay").json()
    assert (gone["state"], gone["can_sign_in"]) == ("not_connected", True)
    assert client.delete("/api/connections/ebay/keys").json()["can_sign_in"] is False
    assert OwnKeys(tmp_path / "keys").of("ebay") == {}


def test_keys_of_a_connected_bank_stay(client):
    type_plaid_keys(client)
    connect_bank(client)
    assert "Disconnect it first" in give(client, "bank/client-id", "c" * 24).json()["detail"]
    assert "Disconnect it first" in client.delete("/api/connections/bank/keys").json()["detail"]
    assert client.app.state.plaid.client_id == PLAID_ID


def test_where_the_notices_wait_is_tried_first(client, monkeypatch):
    waiting = []
    monkeypatch.setattr(NoticeReceiver, "waiting", lambda _self, after: waiting.append(after) or [])
    short = client.post("/api/connections/ebay-notices", json={**NOTICES, "password": "TEST"})
    assert short.status_code == 400 and waiting == []
    saved = client.post("/api/connections/ebay-notices", json=NOTICES).json()
    assert saved == client.get("/api/connections/ebay-notices").json() and waiting == [0]
    assert saved["address"] == "https://notices.test/ebay-closed-accounts"


def test_another_website_is_not_where_the_notices_wait(client, monkeypatch):
    monkeypatch.setattr(NoticeReceiver, "_ask", lambda *_: b"<html>TEST</html>")
    refused = client.post("/api/connections/ebay-notices", json=NOTICES)
    assert refused.status_code == 400 and "isn't where" in refused.json()["detail"]
    assert client.app.state.notice_receiver is None


def test_after_a_disconnect_the_orders_since_the_last_look_still_come_in(client):
    type_ebay_keys(client)
    sign_in_to_ebay(client)
    with session_scope(client.app.state.session_factory) as session:
        ebay_health.worked(session)
        looked = ebay_health.last_looked(session)
        ebay_health.failed(session, EbayError("invalid_client", "TEST"))
        ebay_health.keep_notice(session)
    assert row_of(client, "ebay")["state"] == "broken"
    assert client.delete("/api/connections/ebay").json()["state"] == "not_connected"
    with session_scope(client.app.state.session_factory) as session:
        assert ebay_health.last_looked(session) == looked
        assert session.scalars(select(Notification.id)).all() == []


PATHS = ("ebay/app-id", "ebay/cert-id", "ebay/redirect-name", "bank/client-id", "bank/secret")


def test_who_may_type_them_and_from_where(client, tmp_path, monkeypatch):
    accountant = sign_in(client, "test-accountant")
    for path in PATHS:
        address = f"/api/connections/{path}"
        assert client.post(address, json={"key": "TEST"}, headers=accountant).status_code == 403
        assert "isn't private" in client.post(f"http://192.0.2.7{address}", json={"key": "TEST"}).json()["detail"]
    with_password = start(tmp_path, monkeypatch, sign_in_required=True)
    with_password.headers = client.headers
    ten_minutes_later(with_password)
    for path in PATHS:
        assert give(with_password, path, "TEST").status_code == 428
    assert with_password.post("/api/connections/ebay-notices", json=NOTICES).status_code == 428


def test_neither_the_practice_copy_nor_one_of_several_businesses_has_them(client, tmp_path, monkeypatch):
    type_ebay_keys(client)
    type_plaid_keys(client)
    practice = start(tmp_path, monkeypatch, practice_copy=True)
    assert (practice.app.state.ebay, practice.app.state.plaid) == (None, None)
    practice.headers = client.headers
    assert "practice copy" in give(practice, "ebay/app-id", APP_ID).json()["detail"]
    one_of_several = start(tmp_path, monkeypatch, business_id="2")
    assert (one_of_several.app.state.ebay, one_of_several.app.state.plaid) == (None, None)
    for keys in (one_of_several.app.state.ebay_keys, one_of_several.app.state.plaid_keys):
        assert keys.takes_keys() is False
        with pytest.raises(BookkeepingError, match="no place to keep a key"):
            keys._ready_to_save()


def test_keys_from_the_computers_settings_keep_working(tmp_path, monkeypatch, client):
    from_settings = start(
        tmp_path, monkeypatch, plaid=SimpleNamespace(environment="sandbox", client_id="TEST", secret="")
    )
    from_settings.headers = client.headers
    row = row_of(from_settings, "bank")
    assert (row["can_sign_in"], row["from_settings"]) == (True, True)
    assert type_plaid_keys(from_settings).json()["from_settings"] is False
    assert from_settings.delete("/api/connections/bank/keys").json()["from_settings"] is True
