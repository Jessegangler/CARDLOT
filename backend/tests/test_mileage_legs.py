"""The Mileage log's legs on the server, shared by all partners (issue 76). Every place here is made up."""

from conftest import sign_in

LEGS = "/api/mileage/legs"
MILEAGE = "/api/bookkeeping/events/mileage"


def leg(driver="lucas", day="2026-12-10", miles="32.4", **more):
    return {
        "trip_date": day,
        "driver": driver,
        "category": "Card show",
        "event": "TEST Show",
        "from_place": "TEST Meeting spot",
        "to_place": "TEST Hall",
        "miles": miles,
        "miles_source": "Google Maps",
        "parking_cents": 500,
        "purpose": "TEST card show",
        **more,
    }


def post_month(client, headers, leg_ids, partner="lucas"):
    body = {
        "entry_date": "2026-12-31",
        "partner": partner,
        "trips": [{"trip_date": "2026-12-10", "miles": "32.4", "rate_cents_per_mile": "76", "parking_cents": 500}],
        "leg_ids": leg_ids,
    }
    return client.post(MILEAGE, json=body, headers=headers)


def test_every_partner_sees_every_leg_in_the_year(client):
    lucas, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    added = client.post(LEGS, json=leg(show_key="calendar:12"), headers=lucas)
    assert added.status_code == 201, added.text
    assert added.json()["miles"] == "32.4" and added.json()["entry_id"] is None
    client.post(LEGS, json=leg(driver="jaren", day="2025-06-01"), headers=lucas)

    this_year = client.get(LEGS, params={"year": 2026}, headers=accountant).json()
    assert [(row["driver"], row["show_key"]) for row in this_year] == [("lucas", "calendar:12")]
    assert len(client.get(LEGS, params={"year": 2025}, headers=accountant).json()) == 1
    assert client.post(LEGS, json=leg(), headers=accountant).status_code == 403


def test_bad_legs_are_refused(client):
    headers = sign_in(client, "test-approver")
    assert client.post(LEGS, json=leg(miles="0"), headers=headers).status_code == 422
    assert client.post(LEGS, json=leg(miles="3.25"), headers=headers).status_code == 422  # one decimal
    assert client.post(LEGS, json=leg(from_place="  "), headers=headers).status_code == 400
    assert client.post(LEGS, json=leg(driver="TEST nobody"), headers=headers).status_code == 422


def test_posting_a_month_marks_its_legs_so_none_is_paid_twice_or_deleted(client):
    headers = sign_in(client, "test-approver")
    first = client.post(LEGS, json=leg(), headers=headers).json()["id"]
    jarens = client.post(LEGS, json=leg(driver="jaren"), headers=headers).json()["id"]

    assert post_month(client, headers, [first, jarens]).status_code == 400  # not all Lucas's: nothing booked
    posted = post_month(client, headers, [first])
    assert posted.status_code == 200, posted.text
    entry_id = posted.json()["entry"]["id"]
    assert {row["id"]: row["entry_id"] for row in client.get(LEGS, params={"year": 2026}, headers=headers).json()}[
        first
    ] == entry_id

    again = post_month(client, headers, [first])
    assert again.status_code == 400 and "already posted" in again.json()["detail"]
    assert client.delete(f"{LEGS}/{first}", headers=headers).status_code == 400
    assert client.delete(f"{LEGS}/{jarens}", headers=headers).json() == {"deleted": True}
    assert post_month(client, headers, [9999]).status_code == 404


def test_a_deleted_draft_frees_its_legs(client):
    headers = sign_in(client, "test-approver")
    first = client.post(LEGS, json=leg(), headers=headers).json()["id"]
    entry_id = post_month(client, headers, [first]).json()["entry"]["id"]
    assert client.delete(f"/api/bookkeeping/entries/{entry_id}", headers=headers).status_code == 200
    assert client.get(LEGS, params={"year": 2026}, headers=headers).json()[0]["entry_id"] is None
    assert post_month(client, headers, [first]).status_code == 200


def test_posting_without_legs_works_as_before(client):
    headers = sign_in(client, "test-approver")
    assert post_month(client, headers, []).json()["entry"]["total_cents"] == 2462 + 500


def test_a_leg_brought_over_from_a_browser_keeps_the_entry_that_paid_it(client):
    headers = sign_in(client, "test-approver")
    entry_id = post_month(client, headers, []).json()["entry"]["id"]
    brought = client.post(LEGS, json=leg(entry_id=entry_id), headers=headers)
    assert brought.status_code == 201, brought.text
    assert brought.json()["entry_id"] == entry_id
    again = post_month(client, headers, [brought.json()["id"]])
    assert again.status_code == 400 and "already posted" in again.json()["detail"]

    jarens = client.post(LEGS, json=leg(driver="jaren", entry_id=entry_id), headers=headers)
    assert jarens.status_code == 400 and "isn't jaren's mileage" in jarens.json()["detail"]
    assert client.post(LEGS, json=leg(entry_id=99999), headers=headers).status_code == 400
