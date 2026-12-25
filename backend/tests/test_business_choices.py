"""The shortcuts on Home, which each business can make its own (#494)."""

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
    for url in ("javascript:alert(1)", "file:///etc/hosts", "prices.example.com"):
        answer = client.put(LINKS, headers=owner, json=[{"title": "Guide", "url": url}])
        assert answer.status_code >= 400, url


def test_the_sports_offered_are_the_business_own(client):
    owner = sign_in(client, "test-approver")
    sports = "/api/business/sports"

    def saved():
        return client.get("/api/business", headers=owner).json()["sports"]

    assert saved() == {"hidden": [], "added": []}
    for wrong in ({"hidden": ["Curling"]}, {"added": ["hockey"]}, {"added": [""]}, {"added": ["Darts", "darts"]}):
        assert client.put(sports, headers=owner, json=wrong).status_code >= 400, wrong
    assert client.put(sports, headers=owner, json={"hidden": ["Golf"], "added": [" Darts "]}).status_code == 200
    assert saved() == {"hidden": ["Golf"], "added": ["Darts"]}
