"""The Connections page (#211, #440): the true state of each service, and a key that goes in and never comes out."""

import logging
import stat
import sys
from datetime import UTC, date, datetime

import pytest
from conftest import TEST_PASSWORD, THIS_PC, THIS_PC_ADDRESS, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_outside_analytics import server  # noqa: F401  (a fixture: the stand-in for YouTube)
from test_password_again import ten_minutes_later

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.ebay import EbayClient
from cardlot.ebay_notices import NoticeReceiver
from cardlot.errors import BookkeepingError
from cardlot.front_desk.headers import PERSON
from cardlot.marketing_sources import WhatnotClient, YouTubeClient
from cardlot.models import EbayConnection, EbayHealth, FeedLine, Notification, Role
from cardlot.own_keys import OwnKeys
from cardlot.services import accounts as acct
from cardlot.services import connections
from cardlot.services.auth import create_user

SERVICES = ("bank", "ebay", "whatnot", "youtube")
KEY = "TEST-made-up-key-as-long-as-a-real-one-"  # 39 characters, like Google's
CHANNEL = "@ExampleCardShop"
KEY_PATH = "/api/connections/youtube/key"
CHANNEL_PATH = "/api/connections/youtube/channel"


def state_of(client, headers, service):
    rows = client.get("/api/connections", headers=headers).json()
    return next(row for row in rows if row["key"] == service)


def test_nothing_connected_without_keys(client):
    answer = client.get("/api/connections", headers=sign_in(client, "test-accountant")).json()
    assert [(row["key"], row["state"]) for row in answer] == [(key, "not_connected") for key in SERVICES]
    assert client.get("/api/connections").status_code == 401


def test_a_note_on_any_page_knows_what_is_connected(client):
    """Also for someone who may not open the books, who learns no more than that."""
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-helper", TEST_PASSWORD, Role.HELPER)
    helper = sign_in(client, "test-helper")
    answer = client.get("/api/connections/states", headers=helper).json()
    assert answer == [{"key": key, "state": "not_connected", "unfinished": False} for key in SERVICES]
    assert client.get("/api/connections/files", headers=helper).status_code == 403
    assert client.get("/api/connections/states").status_code == 401


def test_the_newest_day_a_file_brought_in(client):
    owner = sign_in(client, "test-approver")
    answer = client.get("/api/connections/files", headers=owner).json()
    assert {row["key"]: row["newest"] for row in answer} == dict.fromkeys(("bank", "paypal", "venmo", "whatnot"))
    with session_scope(client.app.state.session_factory) as session:
        paypal = acct.account_id(session, acct.PAYPAL)
        for day in (date(2026, 7, 3), date(2026, 7, 9)):
            line = {"description": "Made-up payment", "amount_cents": 1, "dedup_key": f"TEST-{day}", "file_name": "t"}
            session.add(FeedLine(account_id=paypal, line_date=day, **line))
    answer = client.get("/api/connections/files", headers=owner).json()
    assert {row["key"]: row["newest"] for row in answer if row["newest"]} == {"paypal": "2026-07-09"}


def test_a_business_that_brings_in_bank_files_isnt_told_to_connect_a_bank(client):
    """One month after the last file there is one quiet notice, until the next file (#463)."""
    owner = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        bank = acct.account_id(session, acct.BUSINESS_BANK)
        line = {"description": "Made-up payment", "amount_cents": 1, "dedup_key": "TEST", "file_name": "july.csv"}
        in_july = datetime(2026, 7, 9, 12, tzinfo=UTC)
        session.add(FeedLine(account_id=bank, line_date=date(2026, 7, 8), imported_at=in_july, **line))
    assert state_of(client, owner, "bank")["state"] == "by_file"
    for today, said in ((date(2026, 8, 7), 0), (date(2026, 8, 8), 1), (date(2026, 8, 9), 1), (date(2026, 7, 10), 0)):
        with session_scope(client.app.state.session_factory) as session:
            connections.remind_of_bank_file(session, today)
            session.flush()
            assert len(session.scalars(select(Notification)).all()) == said


def test_one_of_several_businesses_only_types_its_channel(tmp_path, server):  # noqa: F811
    (tmp_path / "data").mkdir()
    client = youtube_app(tmp_path, server, business_id="7", youtube_api=YouTubeClient(KEY, "", server.base))
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER).desk_key = "TEST key"
    client.headers = {PERSON: "TEST key"}  # as the front desk says who it is
    before = state_of(client, client.headers, "youtube")
    assert (before["state"], before["can_sign_in"]) == ("not_connected", True)
    server.answers["/channels"] = (200, {"items": [{"statistics": {"viewCount": "5", "subscriberCount": "1"}}]})
    saved = client.post(CHANNEL_PATH, json={"channel": CHANNEL})
    assert (saved.json()["state"], saved.json()["account"]) == ("connected", CHANNEL)
    answer = client.get("/api/connections").text
    assert KEY not in answer and '"from_settings":true' not in answer and '"takes_keys":true' not in answer


def test_ebay_keys_on_the_pc_but_not_signed_in(client):
    client.app.state.ebay = EbayClient("TEST-id", "TEST-secret-not-shown", "TEST-redirect", "sandbox")
    response = client.get("/api/connections", headers=sign_in(client, "test-approver"))
    assert next(row["state"] for row in response.json() if row["key"] == "ebay") == "not_connected"
    assert "TEST-secret" not in response.text and "TEST-id" not in response.text


def test_only_the_approver_sees_what_to_paste_at_ebay(client):
    path = "/api/connections/ebay-notices"
    approver = sign_in(client, "test-approver")
    assert client.get(path, headers=approver).status_code == 404  # not set up yet
    client.app.state.notice_receiver = NoticeReceiver("https://notices.test", "TEST-password-of-at-least-32-characters")
    assert client.get(path, headers=approver).json()["address"] == "https://notices.test/ebay-closed-accounts"
    refused = client.get(path, headers=sign_in(client, "test-accountant"))
    assert refused.status_code == 403 and "token" not in refused.text


def test_an_ebay_sign_in_that_ended_says_so(client):
    client.app.state.ebay = EbayClient("TEST-id", "TEST-secret", "TEST-redirect", "sandbox")
    with session_scope(client.app.state.session_factory) as session:
        session.add(EbayConnection(environment="sandbox", refresh_token_encrypted="TEST"))
    approver = sign_in(client, "test-approver")
    assert state_of(client, approver, "ebay")["state"] == "connected"
    with session_scope(client.app.state.session_factory) as session:
        session.add(EbayHealth(failing_since=datetime.now(UTC), kind="sign_in", reason="The eBay sign-in ended."))
    broken = state_of(client, approver, "ebay")
    assert broken["state"] == "broken" and "connect eBay again" in broken["problem"]


# YouTube, against a stand-in that answers like it


def youtube_app(tmp_path, server, sign_in_required=False, **more):  # noqa: F811
    """The app as it is after a start, with what was saved before in ``tmp_path``."""
    app = create_app(
        f"sqlite:///{tmp_path / 'data' / 'test.db'}",
        tmp_path / "data" / "files",
        sign_in_required,
        key_dir=tmp_path / "keys",
        **more,
    )
    youtube = app.state.youtube_connection
    youtube.make_client = lambda key, channel: YouTubeClient(key, channel, server.base)
    youtube._use_saved()
    return TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)


@pytest.fixture
def youtube(tmp_path, server):  # noqa: F811
    (tmp_path / "data").mkdir()
    client = youtube_app(tmp_path, server)
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
        create_user(session, "test-accountant", TEST_PASSWORD, Role.ACCOUNTANT)
    client.headers = sign_in(client, "test-approver")
    server.answers["/i18nLanguages"] = (200, {"items": []})
    server.answers["/channels"] = (200, {"items": [{"statistics": {"viewCount": "2590", "subscriberCount": "123"}}]})
    return client


def connect(client):
    assert client.post(KEY_PATH, json={"key": f"  {KEY}\n"}).status_code == 200
    return client.post(CHANNEL_PATH, json={"channel": f"https://www.youtube.com/{CHANNEL}/videos"})


def test_connecting_youtube_works_at_once_and_after_a_restart(youtube, tmp_path, server):  # noqa: F811
    assert youtube.post(KEY_PATH, json={"key": KEY}).json()["state"] == "not_connected"  # a key alone isn't enough
    connected = connect(youtube).json()
    assert (connected["state"], connected["account"], connected["problem"]) == ("connected", CHANNEL, "")
    assert youtube.get("/api/performance/outside-analytics/youtube").json()["figures"]["views"] == 2590

    again = youtube_app(tmp_path, server)
    headers = sign_in(again, "test-approver")
    assert state_of(again, headers, "youtube")["state"] == "not_checked"  # it hasn't reached YouTube yet
    assert again.post("/api/connections/youtube/check", headers=headers).json()["state"] == "connected"

    assert again.delete("/api/connections/youtube", headers=headers).json()["state"] == "not_connected"
    assert OwnKeys(tmp_path / "keys").of("youtube") == {}


def test_the_key_is_nowhere_to_be_read(youtube, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    answers = [youtube.post(KEY_PATH, json={"key": KEY}).text, connect(youtube).text]
    answers += [youtube.get("/api/connections").text, youtube.get("/api/audit-log").text]
    broken = [youtube.post(KEY_PATH, json={"key": [KEY]}), youtube.post(KEY_PATH, content=f'{{"key": "{KEY}')]
    assert [answer.status_code for answer in broken] == [422, 422]
    answers += [answer.text for answer in broken]
    assert KEY not in "".join(answers) + caplog.text
    in_data = [path for path in (tmp_path / "data").rglob("*") if path.is_file()]
    assert in_data and all(KEY.encode() not in path.read_bytes() for path in in_data)
    if sys.platform != "win32":
        assert stat.S_IMODE((tmp_path / "keys" / "services.keys").stat().st_mode) == 0o600


@pytest.mark.parametrize(
    ("typed", "advice"),
    [
        ("", "Paste the key first"),
        (CHANNEL, "looks like the channel's name"),
        ("GOCSPX-TEST", "choose “Create credentials”, then “API key”"),
        ("two words", "more here than the key"),
        ("TEST\r\nX-Other: 1", "more here than the key"),
    ],
)
def test_the_wrong_thing_pasted_never_leaves_cardlot(youtube, server, typed, advice):  # noqa: F811
    refused = youtube.post(KEY_PATH, json={"key": typed})
    assert refused.status_code == 400 and advice in refused.json()["detail"]
    assert server.asked == []


@pytest.mark.parametrize(
    ("status", "error", "advice"),
    [
        (400, {"details": [{"reason": "API_KEY_INVALID"}]}, "doesn't know this YouTube key"),
        (403, {"errors": [{"reason": "accessNotConfigured"}]}, "still off"),
        (403, {"details": [{"reason": "API_KEY_SERVICE_BLOCKED"}]}, "isn't allowed to read YouTube"),
        (403, {"errors": [{"reason": "quotaExceeded"}]}, "try again tomorrow"),
        (503, {}, "isn't answering right now"),
    ],
)
def test_a_new_key_that_fails_leaves_the_working_one(youtube, server, status, error, advice):  # noqa: F811
    connect(youtube)
    server.answers["/i18nLanguages"] = (status, {"error": {"message": "TEST", **error}})
    refused = youtube.post(KEY_PATH, json={"key": "TEST-other-key"})
    assert refused.status_code == 400 and advice in refused.json()["detail"]
    assert youtube.app.state.youtube_connection.saved() == {"key": KEY, "channel": CHANNEL}
    assert state_of(youtube, None, "youtube")["state"] == "connected"


def test_a_channel_that_does_not_exist_is_not_connected(youtube, server):  # noqa: F811
    assert "one step back" in youtube.post(CHANNEL_PATH, json={"channel": CHANNEL}).json()["detail"]
    youtube.post(KEY_PATH, json={"key": KEY})
    server.answers["/channels"] = (200, {"items": []})
    refused = youtube.post(CHANNEL_PATH, json={"channel": "Example"})
    assert refused.status_code == 400 and "no channel called @Example" in refused.json()["detail"]
    assert state_of(youtube, None, "youtube")["state"] == "not_connected"


def test_a_key_that_stops_working_shows_and_try_again_asks_again(youtube, server):  # noqa: F811
    connect(youtube)
    youtube.app.state.youtube_connection._use_saved()  # as after a start
    works = server.answers["/channels"]
    server.answers["/channels"] = (400, {"error": {"message": "TEST", "details": [{"reason": "API_KEY_INVALID"}]}})
    broken = youtube.post("/api/connections/youtube/check").json()
    assert broken["state"] == "broken" and "doesn't know this YouTube key" in broken["problem"]
    server.answers["/channels"] = works
    assert youtube.post("/api/connections/youtube/check").json()["state"] == "connected"


def test_the_bell_rings_once_when_the_key_stops_and_stops_when_it_works(youtube, server):  # noqa: F811
    figures = "/api/performance/outside-analytics/youtube"
    check = "/api/connections/youtube/check"

    def bell():
        told = youtube.get("/api/notifications").json()
        return [(each["title"], each["screen"]) for each in told if each["kind"] == "connection_broke"]

    connect(youtube)
    works = server.answers["/channels"]
    forget_answer = youtube.app.state.youtube_connection._use_saved
    server.answers["/channels"] = (503, {})
    forget_answer()
    youtube.get(figures)
    assert bell() == []  # passes by itself

    server.answers["/channels"] = (400, {"error": {"message": "TEST", "details": [{"reason": "API_KEY_INVALID"}]}})
    youtube.post(check)
    youtube.post(check)
    assert youtube.get(figures).json()["state"] == "error"
    assert bell() == [("The connection to YouTube needs you", "connections")]

    server.answers["/channels"] = (503, {})
    youtube.post(check)
    assert len(bell()) == 1  # nobody fixed the key yet
    server.answers["/channels"] = works
    youtube.post(check)
    assert bell() == []

    server.answers["/channels"] = (400, {"error": {"message": "TEST", "details": [{"reason": "API_KEY_INVALID"}]}})
    forget_answer()
    youtube.get(figures)
    assert len(bell()) == 1
    youtube.delete("/api/connections/youtube")
    assert bell() == []


def test_a_key_in_what_the_service_says_is_never_shown_or_saved(youtube, server):  # noqa: F811
    connect(youtube)
    sentence = f"Permission denied: Consumer 'api_key:{KEY}' can't do this."
    server.answers["/channels"] = (403, {"error": {"message": sentence, "details": [{"reason": "TEST_NEW_REASON"}]}})
    youtube.app.state.youtube_connection._use_saved()
    youtube.get("/api/performance/outside-analytics/youtube")
    page = youtube.post("/api/connections/youtube/check")
    told = youtube.get("/api/notifications")
    assert "Consumer 'api_key:(your key)' can't do this." in page.text
    assert "Consumer 'api_key:(your key)' can't do this." in told.text
    assert KEY not in page.text + told.text

    server.answers["/shows"] = (401, {"detail": f"TEST token {KEY} is not valid"})
    with pytest.raises(BookkeepingError) as refused:
        list(WhatnotClient(KEY, api=server.base).ended_shows())
    assert "is not valid" in str(refused.value) and KEY not in str(refused.value)


def test_a_key_without_a_channel_can_be_removed(youtube, tmp_path):
    assert youtube.post(KEY_PATH, json={"key": KEY}).json()["unfinished"] is True
    assert youtube.delete("/api/connections/youtube").json()["unfinished"] is False
    assert OwnKeys(tmp_path / "keys").of("youtube") == {}


def test_a_key_that_cannot_be_encrypted_is_not_saved(tmp_path, monkeypatch):
    def refuse(plain):
        raise ValueError("TEST: Windows refuses")

    monkeypatch.setattr("cardlot.own_keys._locked", refuse)
    keys = OwnKeys(tmp_path)
    with pytest.raises(BookkeepingError, match="can't save its keys"):
        keys.save("youtube", key=KEY)
    assert keys.of("youtube") == {}


def test_who_may_enter_a_key_and_from_where(youtube, server):  # noqa: F811
    accountant = sign_in(youtube, "test-accountant")
    assert youtube.post(KEY_PATH, json={"key": KEY}, headers=accountant).status_code == 403
    assert youtube.post(CHANNEL_PATH, json={"channel": CHANNEL}, headers=accountant).status_code == 403
    assert youtube.delete("/api/connections/youtube", headers=accountant).status_code == 403
    not_private = youtube.post("http://192.0.2.7" + KEY_PATH, json={"key": KEY})
    assert not_private.status_code == 400 and "isn't private" in not_private.json()["detail"]
    assert server.asked == []
    assert youtube.post("https://cards.test" + KEY_PATH, json={"key": KEY}).status_code == 200


def test_with_sign_in_on_the_password_is_asked_again(youtube, tmp_path, server):  # noqa: F811
    client = youtube_app(tmp_path, server, sign_in_required=True)
    client.headers = youtube.headers
    ten_minutes_later(client)
    assert client.post(KEY_PATH, json={"key": KEY}).status_code == 428
    assert server.asked == []


def test_the_practice_copy_connects_to_nothing(youtube, tmp_path, server):  # noqa: F811
    connect(youtube)
    server.asked.clear()
    practice = youtube_app(tmp_path, server, practice_copy=True)
    practice.headers = youtube.headers
    assert {row["state"] for row in practice.get("/api/connections").json()} == {"not_connected"}
    refused = practice.post(KEY_PATH, json={"key": KEY})
    assert refused.status_code == 400 and "practice copy" in refused.json()["detail"]
    assert server.asked == []


def test_a_key_from_the_computers_settings_says_so(client):
    client.app.state.outside_analytics._whatnot = WhatnotClient("TEST-token")
    row = state_of(client, sign_in(client, "test-approver"), "whatnot")
    assert (row["state"], row["from_settings"]) == ("not_checked", True)


def test_a_file_that_cannot_be_opened_asks_for_the_keys_again(tmp_path):
    (tmp_path / "services.keys").write_bytes(b"TEST from another PC")
    keys = OwnKeys(tmp_path)
    assert keys.of("youtube") == {}
    keys.save("youtube", key=KEY)
    assert keys.of("youtube") == {"key": KEY}


def test_a_file_that_cannot_be_read_keeps_nothing_closed_and_is_not_replaced(youtube, tmp_path):
    (tmp_path / "keys" / "services.keys").mkdir(parents=True)  # stands in for a disk that refuses
    app = create_app(f"sqlite:///{tmp_path / 'data' / 'test.db'}", key_dir=tmp_path / "keys")
    client = TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)
    assert state_of(client, sign_in(client, "test-approver"), "youtube")["state"] == "not_connected"
    refused = youtube.post(KEY_PATH, json={"key": KEY})
    assert refused.status_code == 400 and "can't read its keys" in refused.json()["detail"]


# Whatnot, against the same stand-in

WHATNOT_KEY = "wn_pat_tk_TEST-made-up"
WHATNOT_PATH = "/api/connections/whatnot/key"


@pytest.fixture
def whatnot(youtube, server):  # noqa: F811
    youtube.app.state.whatnot_connection.make_client = lambda key: WhatnotClient(key, server.base)
    show = {"id": "TEST-1", "title": "TEST show", "scheduled_start_at": datetime.now(UTC).isoformat()}
    server.answers["/shows"] = (200, {"data": [show]})
    server.answers["/analytics/shows/TEST-1"] = (200, {"distinct_viewers_count": 7, "show_impression_count": 70})
    return youtube


def test_connecting_whatnot_works_at_once_and_disconnects(whatnot, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    connected = whatnot.post(WHATNOT_PATH, json={"key": f" {WHATNOT_KEY}\n"})
    assert (connected.json()["state"], connected.json()["from_settings"]) == ("connected", False)
    assert whatnot.get("/api/performance/outside-analytics/whatnot").json()["figures"]["viewers"] == 7
    assert OwnKeys(tmp_path / "keys").of("whatnot") == {"key": WHATNOT_KEY}
    told = connected.text + whatnot.get("/api/connections").text + whatnot.get("/api/audit-log").text + caplog.text
    assert WHATNOT_KEY not in told
    in_data = [path for path in (tmp_path / "data").rglob("*") if path.is_file()]
    assert all(WHATNOT_KEY.encode() not in path.read_bytes() for path in in_data)
    assert whatnot.delete("/api/connections/whatnot").json()["state"] == "not_connected"
    assert OwnKeys(tmp_path / "keys").of("whatnot") == {}


@pytest.mark.parametrize(
    ("path", "status", "advice"),
    [
        ("/shows", 401, "Make a new one"),
        ("/shows", 403, "read:shows"),
        ("/analytics/shows/TEST-1", 403, "read:reports"),
        ("/shows", 503, "isn't answering right now"),
    ],
)
def test_a_whatnot_key_that_fails_leaves_the_working_one(whatnot, tmp_path, server, path, status, advice):  # noqa: F811
    whatnot.post(WHATNOT_PATH, json={"key": WHATNOT_KEY})
    server.answers[path] = (status, {"detail": "TEST"})
    refused = whatnot.post(WHATNOT_PATH, json={"key": "wn_pat_tk_TEST-other"})
    assert refused.status_code == 400 and advice in refused.json()["detail"]
    assert OwnKeys(tmp_path / "keys").of("whatnot") == {"key": WHATNOT_KEY}


def test_a_whatnot_key_is_asked_for_as_carefully_as_youtubes(whatnot, tmp_path, server):  # noqa: F811
    server.asked.clear()
    assert "begins with wn_pat_tk_" in whatnot.post(WHATNOT_PATH, json={"key": KEY}).json()["detail"]
    accountant = sign_in(whatnot, "test-accountant")
    assert whatnot.post(WHATNOT_PATH, json={"key": WHATNOT_KEY}, headers=accountant).status_code == 403
    assert whatnot.delete("/api/connections/whatnot", headers=accountant).status_code == 403
    not_private = whatnot.post("http://192.0.2.7" + WHATNOT_PATH, json={"key": WHATNOT_KEY})
    assert not_private.status_code == 400 and "isn't private" in not_private.json()["detail"]
    client = youtube_app(tmp_path, server, sign_in_required=True)
    client.headers = whatnot.headers
    ten_minutes_later(client)
    assert client.post(WHATNOT_PATH, json={"key": WHATNOT_KEY}).status_code == 428
    assert server.asked == []
