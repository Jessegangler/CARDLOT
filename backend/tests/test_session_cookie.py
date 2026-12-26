"""The session is in a cookie that no script on a page can read (#438)."""

import pytest
from conftest import TEST_PASSWORD, app_client

SIGN_IN = {"username": "test-approver", "password": TEST_PASSWORD}
ME = "/api/auth/me"


def test_a_page_never_gets_to_see_the_session(client):
    answer = client.post("/api/auth/sign-in", json=SIGN_IN)
    cookie = answer.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api" in cookie
    assert answer.cookies["cardlot_session"] not in answer.text

    assert client.get(ME).json()["username"] == "test-approver"  # the browser sends it by itself
    client.post("/api/auth/sign-out")
    assert "cardlot_session" not in client.cookies and client.get(ME).status_code == 401


def test_online_it_only_travels_over_https(client):
    assert "secure" not in client.post("/api/auth/sign-in", json=SIGN_IN).headers["set-cookie"].lower()
    client.app.state.restart = lambda: None
    assert "secure" in client.post("/api/auth/sign-in", json=SIGN_IN).headers["set-cookie"].lower()


@pytest.mark.parametrize("asked_by", ["cross-site", "same-site"])
def test_another_page_cannot_use_it(client, asked_by):
    client.post("/api/auth/sign-in", json=SIGN_IN)
    body = {"display_name": "TEST changed"}
    refused = client.patch("/api/users/me", json=body, headers={"Sec-Fetch-Site": asked_by})
    assert refused.status_code == 403
    assert client.patch("/api/users/me", json=body, headers={"Sec-Fetch-Site": "same-origin"}).status_code == 200


def test_a_tab_opened_by_someone_else_saves_nothing(client):
    """Two tabs share the cookie: after someone else signs in, or picks another business, the older tab is refused."""
    opened_as = {"X-Cardlot-Account": client.post("/api/auth/sign-in", json=SIGN_IN).json()["user"]["account"]}
    body = {"display_name": "TEST changed"}
    assert client.patch("/api/users/me", json=body, headers=opened_as).status_code == 200

    client.app.state.business_id = "2"
    assert client.patch("/api/users/me", json=body, headers=opened_as).status_code == 412
    client.app.state.business_id = ""
    client.post("/api/auth/sign-in", json=SIGN_IN | {"username": "test-accountant"})
    assert client.patch("/api/users/me", json=body, headers=opened_as).status_code == 412
    now = client.get(ME, headers=opened_as).json()  # so that tab can find out, and load again
    assert (now["username"], now["display_name"]) == ("test-accountant", "")


def test_the_practice_copy_beside_it_has_its_own(tmp_path, monkeypatch):
    practice = app_client(tmp_path, monkeypatch, practice_copy=True)
    assert "cardlot_practice" in practice.post("/api/auth/sign-in", json=SIGN_IN).cookies
