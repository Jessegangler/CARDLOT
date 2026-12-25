"""The Connections tab (#211): the true state, with keys on the PC and without, and never a key."""

from conftest import sign_in

from cardlot.ebay import EbayClient
from cardlot.ebay_notices import NoticeReceiver


def test_nothing_connected_without_keys(client):
    answer = client.get("/api/connections", headers=sign_in(client, "test-accountant")).json()
    assert answer == [
        {"key": key, "keys_on_pc": False, "connected": False} for key in ("bank", "ebay", "whatnot", "youtube")
    ]
    assert client.get("/api/connections").status_code == 401


def test_ebay_keys_on_the_pc_but_not_signed_in(client):
    client.app.state.ebay = EbayClient("TEST-id", "TEST-secret-not-shown", "TEST-redirect", "sandbox")
    response = client.get("/api/connections", headers=sign_in(client, "test-approver"))
    ebay = next(row for row in response.json() if row["key"] == "ebay")
    assert ebay == {"key": "ebay", "keys_on_pc": True, "connected": False}
    assert "TEST-secret" not in response.text and "TEST-id" not in response.text


def test_only_the_approver_sees_what_to_paste_at_ebay(client):
    path = "/api/connections/ebay-notices"
    approver = sign_in(client, "test-approver")
    assert client.get(path, headers=approver).status_code == 404  # not set up yet
    client.app.state.notice_receiver = NoticeReceiver("https://notices.test", "TEST-password-of-at-least-32-characters")
    assert client.get(path, headers=approver).json()["address"] == "https://notices.test/ebay-closed-accounts"
    refused = client.get(path, headers=sign_in(client, "test-accountant"))
    assert refused.status_code == 403 and "token" not in refused.text
