"""What feeds "This week" on Home, and changing it (#202, part 4)."""

from conftest import sign_in

URL = "/api/what-we-track/week-reel"


def test_this_week_can_be_changed_by_a_partner_and_read_by_all(client):
    headers = sign_in(client, "test-approver")
    first = client.get(URL, headers=headers).json()
    assert (first["areas"], first["days"]) == ([], 7) and "Sales" in first["choices"]
    changed = client.put(URL, json={"areas": ["Sales", "Listings", "Sales"], "days": 14}, headers=headers).json()
    assert (changed["areas"], changed["days"]) == (["Listings", "Sales"], 14)
    accountant = sign_in(client, "test-accountant")
    assert client.get(URL, headers=accountant).json()["days"] == 14
    assert client.put(URL, json={"days": 3}, headers=accountant).status_code == 403
    assert client.put(URL, json={"areas": ["System"]}, headers=headers).status_code == 400
    assert client.put(URL, json={"days": 90}, headers=headers).status_code == 400
