"""The shortcuts on Home and the price groups, which each business can make its own (#494)."""

from conftest import sign_in

LINKS = "/api/business/home-links"


def test_home_starts_with_card_ladder_and_takes_the_business_own_links(client):
    owner = sign_in(client, "test-approver")
    assert [link["title"] for link in client.get(LINKS, headers=owner).json()] == ["Card Ladder"]
    own = [{"title": "  Price   guide ", "url": "https://prices.example.com/cards", "note": ""}]
    assert client.put(LINKS, headers=owner, json=own).status_code == 200
    assert client.get(LINKS, headers=owner).json() == [{**own[0], "title": "Price guide"}]
    assert client.put(LINKS, headers=owner, json=[]).json() == []
    assert client.get(LINKS, headers=owner).json() == []


def test_only_a_web_page_can_be_a_shortcut(client):
    owner = sign_in(client, "test-approver")
    for url in ("javascript:alert(1)", "file:///etc/hosts", "https://[x", "prices.example.com"):
        answer = client.put(LINKS, headers=owner, json=[{"title": "Guide", "url": url}])
        assert answer.status_code >= 400, url


"""Things CARDLOT starts one way and each business can set its own (#494): the shortcuts on Home, the price groups,
the sports offered, and in features.py what the business uses."""


def test_only_the_owner_changes_the_main_color_and_everyone_sees_it(client):
    owner, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    color = "/api/business/main-color"
    assert client.get("/api/business", headers=accountant).json()["main_color"] == "red"
    assert client.put(color, headers=accountant, json={"color": "blue"}).status_code == 403
    assert client.put(color, headers=owner, json={"color": "url(x)"}).status_code == 400
    assert client.put(color, headers=owner, json={"color": "blue"}).status_code == 200
    assert client.get("/api/business", headers=accountant).json()["main_color"] == "blue"
