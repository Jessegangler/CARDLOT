"""What the business uses (#492): turning a part off hides it and changes nothing else."""

from conftest import sign_in

from cardlot.models import Card, CardStatus
from cardlot.services import features

FEATURES = "/api/business/features"
OFF = ["workers"]  # until the owner turns it on


def by_key(answer) -> dict:
    return {feature["key"]: feature for feature in answer.json()}


def test_everything_is_on_until_the_owner_turns_it_off(client):
    owner = sign_in(client, "test-approver")
    assert [key for key, feature in by_key(client.get(FEATURES, headers=owner)).items() if not feature["on"]] == OFF
    assert client.get("/api/business", headers=owner).json()["features_off"] == OFF

    off = client.put(f"{FEATURES}/whatnot", headers=owner, json={"on": False})
    assert [key for key, feature in by_key(off).items() if not feature["on"]] == ["whatnot", *OFF]
    client.put(f"{FEATURES}/whatnot", headers=owner, json={"on": False})  # twice is the same as once
    other = sign_in(client, "test-accountant")
    assert client.get("/api/business", headers=other).json()["features_off"] == ["whatnot", *OFF]

    client.put(f"{FEATURES}/whatnot", headers=owner, json={"on": True})
    assert client.get("/api/business", headers=other).json()["features_off"] == OFF


def test_what_starts_off_is_turned_on_and_off_again(client):
    owner = sign_in(client, "test-approver")
    for on, off in ((True, []), (True, []), (False, OFF), (True, [])):
        assert client.put(f"{FEATURES}/workers", headers=owner, json={"on": on}).status_code == 200
        assert client.get("/api/business", headers=owner).json()["features_off"] == off


def test_only_the_owner_turns_things_off_and_only_what_is_on_the_list(client):
    other = sign_in(client, "test-accountant")
    assert client.put(f"{FEATURES}/ebay", headers=other, json={"on": False}).status_code == 403
    owner = sign_in(client, "test-approver")
    assert client.put(f"{FEATURES}/bookkeeping", headers=owner, json={"on": False}).status_code >= 400


def test_it_says_what_is_still_open(session):
    session.add_all(
        Card(serial=f"CL-9{number}", description="Made-up card", cost_cents=100, status=status)
        for number, status in enumerate([CardStatus.LISTED, CardStatus.LISTED, CardStatus.AT_GRADER])
    )
    session.flush()
    said = {feature.key: feature.still_open for feature in features.all_features(session)}
    assert said["ebay"] == ["2 cards are listed"]
    assert said["grading"] == ["1 card is at a grader"]
    assert said["in_person"] == said["low_value"] == []
