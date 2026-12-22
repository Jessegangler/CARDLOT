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


def test_the_drive_to_a_show_is_saved_both_ways_and_once(client):
    headers, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    show = {"client_id": "test-show-1", "name": "TEST Novi", "show_date": "2026-12-20", "start_cash_cents": 0}
    show_id = client.post("/api/card-shows", json=show | {"place": "TEST Hall"}, headers=headers).json()["id"]
    path = f"/api/mileage/shows/{show_id}/legs"
    there = leg(day="2026-12-20", event="TEST Novi")
    back = there | {"from_place": "TEST Hall", "to_place": "TEST Meeting spot", "parking_cents": 0}
    refused = client.post(path, json=[there, back], headers=headers)
    assert refused.status_code == 400 and "Finish the event" in refused.json()["detail"]
    client.post(f"/api/card-shows/{show_id}/close", json={"counted_cash_cents": 0}, headers=headers)

    assert client.post(path, json=[there, back | {"from_place": " "}], headers=headers).status_code == 400
    assert client.get(path, headers=headers).json() == []  # all of it or nothing
    assert client.post(path, json=[there, back], headers=accountant).status_code == 403
    for _ in range(2):
        saved = client.post(path, json=[there, back], headers=headers).json()
        assert [(each["to_place"], each["show_key"]) for each in saved] == [
            ("TEST Hall", f"card_show:{show_id}"),
            ("TEST Meeting spot", f"card_show:{show_id}"),
        ]
    other = client.post(path, json=[there | {"driver": "jaren"}], headers=headers).json()
    assert [each["driver"] for each in other] == ["lucas", "lucas", "jaren"]


def test_a_drive_logged_by_hand_counts_for_its_show(client):
    headers = sign_in(client, "test-approver")
    show = {"client_id": "test-show-1", "name": "TEST Novi", "show_date": "2026-12-20", "start_cash_cents": 0}
    show_id = client.post("/api/card-shows", json=show | {"place": "TEST Hall"}, headers=headers).json()["id"]
    by_place = leg(day="2026-12-20", event="", to_place="test  hall")
    for each in (by_place, leg(day="2026-12-20", event="", to_place="TEST Shop"), leg(day="2026-12-19")):
        client.post(LEGS, json=each, headers=headers)
    found = client.get(f"/api/mileage/shows/{show_id}/legs", headers=headers).json()
    assert [each["to_place"] for each in found] == ["test  hall"]


def test_a_show_without_a_drive_is_remembered_until_it_is_logged_or_there_was_none(client):
    headers, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")

    def finished_show(number, day):
        show = {"client_id": f"test-show-{number}", "name": f"TEST show {number}", "show_date": day}
        show_id = client.post("/api/card-shows", json=show | {"start_cash_cents": 0}, headers=headers).json()["id"]
        client.post(f"/api/card-shows/{show_id}/close", json={"counted_cash_cents": 0}, headers=headers)
        return show_id

    def reminded():
        lines = client.get("/api/mileage/shows-without-drive", headers=accountant).json()
        bell = [each["title"] for each in client.get("/api/notifications", headers=accountant).json()]
        drives = sorted(title for title in bell if title.startswith("Log the drive"))
        assert drives == [f"Log the drive to {line['name']}" for line in lines]
        return [line["id"] for line in lines]

    first, second = finished_show(1, "2026-12-13"), finished_show(2, "2026-12-20")
    assert reminded() == [first, second]
    notice = client.get("/api/notifications", headers=headers).json()[0]["id"]
    client.post("/api/notifications/read", json={"notification_ids": [notice], "read": True}, headers=headers)

    by_hand = client.post(LEGS, json=leg(day="2026-12-20", event="test show 2"), headers=headers).json()["id"]
    assert reminded() == [first]
    client.delete(f"{LEGS}/{by_hand}", headers=headers)
    assert reminded() == [first, second]

    none = f"/api/mileage/shows/{first}/no-drive"
    assert client.put(none, json={"no_drive": True}, headers=accountant).status_code == 403
    client.put(none, json={"no_drive": True}, headers=headers)
    assert reminded() == [second]
    events = client.get("/api/audit-log", headers=headers).json()["events"]
    assert events[0]["text"] == "Said there was no drive to log for the card show TEST show 1"
    client.put(none, json={"no_drive": False}, headers=headers)
    assert reminded() == [first, second]
    client.post(f"/api/card-shows/{second}/open-again", headers=headers)
    assert reminded() == [first]  # it isn't over yet
