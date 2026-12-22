"""The Connections tab (#211): the true state, with keys on the PC and without, and never a key."""

from conftest import sign_in

from cardlot.ebay import EbayClient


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
