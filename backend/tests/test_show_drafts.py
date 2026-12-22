"""Half-typed entries of a card show on the server (#233). Everything is made up."""

import pytest
from conftest import sign_in
from test_card_shows import URL, balances, bought, opened, sale

from cardlot.services import show_drafts


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def path(client, headers):
    return f"{URL}/{opened(client, headers)['id']}"


def typed(total="1", device="test-device-1", **more):
    return {"kind": "sale", "content": {"total": total}, "device_id": device, "device": "iPad"} | more


def drafts(client, headers, path):
    return client.get(path, headers=headers).json()["drafts"]


def test_what_is_typed_shows_on_other_devices_until_it_is_sold(client, headers, path):
    [card] = bought(client, headers, "TEST A")
    before = balances(client)
    for total in ("2", "21.20"):
        assert client.put(f"{path}/drafts/test-sale-1", json=typed(total), headers=headers).status_code == 200
    [draft] = drafts(client, headers, path)
    assert (draft["kind"], draft["content"], draft["device"]) == ("sale", {"total": "21.20"}, "iPad")
    assert balances(client) == before

    shown = client.post(f"{path}/sales", json=sale(card), headers=headers).json()
    assert (len(shown["sales"]), shown["drafts"]) == (1, [])
    client.put(f"{path}/drafts/test-sale-1", json=typed("2"), headers=headers)  # typed before, arrived later
    assert drafts(client, headers, path) == []


def test_after_another_device_goes_on_the_first_one_cant_save_over_it(client, headers, path):
    draft = f"{path}/drafts/test-sale-1"
    client.put(draft, json=typed("1"), headers=headers)
    other = typed("2", device="test-device-2")
    assert client.put(draft, json=other, headers=headers).status_code == 400
    assert client.put(draft, json=other | {"take_over": True}, headers=headers).status_code == 200
    refused = client.put(draft, json=typed("3"), headers=headers)
    assert refused.status_code == 400 and "another device" in refused.json()["detail"]
    client.delete(draft, params={"device_id": "test-device-1"}, headers=headers)
    assert [each["content"] for each in drafts(client, headers, path)] == [{"total": "2"}]
    client.delete(draft, params={"device_id": "test-device-2"}, headers=headers)
    assert drafts(client, headers, path) == []


def test_junk_and_readers_are_refused(client, headers, path, monkeypatch):
    draft = f"{path}/drafts/test-sale-1"
    assert client.put(draft, json=typed(kind="gift"), headers=headers).status_code == 422
    monkeypatch.setattr(show_drafts, "MAX_CONTENT_CHARS", 10)
    assert client.put(draft, json=typed("1" * 20), headers=headers).status_code == 400
    assert client.put(f"{URL}/999/drafts/test-sale-1", json=typed(), headers=headers).status_code == 404
    reader = sign_in(client, "test-accountant")
    assert client.put(draft, json=typed(), headers=reader).status_code == 403
