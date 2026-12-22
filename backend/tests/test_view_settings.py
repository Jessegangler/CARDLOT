"""Each person's own setup of a screen: /api/users/me/views/{view}."""

from conftest import sign_in

URL = "/api/users/me/views/inventory"


def test_each_person_keeps_their_own(client):
    jesse, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    assert client.get(URL, headers=jesse).json() == {}
    client.put(URL, json={"columns": ["description"]}, headers=jesse)
    client.put(URL, json={"columns": ["description", "sport"]}, headers=jesse)
    assert client.get(URL, headers=jesse).json() == {"columns": ["description", "sport"]}
    assert client.get(URL, headers=accountant).json() == {}


def test_the_accountant_may_save_too(client):
    accountant = sign_in(client, "test-accountant")
    assert client.put(URL, json={"view": "sold"}, headers=accountant).status_code == 200


def test_unknown_screens_and_huge_settings_are_refused(client):
    headers = sign_in(client, "test-approver")
    assert client.put("/api/users/me/views/nonsense", json={}, headers=headers).status_code == 400
    assert client.put(URL, json={"filters": "x" * 30_000}, headers=headers).status_code == 400
    assert client.get(URL, headers=headers).json() == {}
