"""Card shows and streams on the calendar and in Events: one event, never two (#150). Made-up events only."""

from datetime import date, timedelta

import pytest
from conftest import sign_in

from cardlot.services import calendar_shows

EVENTS, SHOWS = "/api/calendar/events", "/api/card-shows"
TODAY = date(2027, 1, 4)  # a Monday
DAY = "2027-01-09"
SHOW = {"title": "TEST Novi", "type": "show", "start_date": DAY, "location": "TEST hall"}
WEEKLY = SHOW | {"repeat": "weekly", "weekdays": [6]}


@pytest.fixture
def headers(client, monkeypatch):
    monkeypatch.setattr(calendar_shows, "today", lambda: TODAY)
    return sign_in(client, "test-approver")


def added(client, headers, **event):
    return client.post(EVENTS, json=event, headers=headers).json()["id"]


def show_of(client, headers, event_id, day=DAY):
    answer = client.post(f"{EVENTS}/{event_id}/show", json={"day": day}, headers=headers)
    assert answer.status_code == 200, answer.text
    return answer.json()["show_id"]


def start(client, headers, show_id):
    assert client.post(f"{SHOWS}/{show_id}/start", json={"start_cash_cents": 0}, headers=headers).status_code == 200


def listed(client, headers):
    rows = client.get("/api/events", headers=headers).json()
    return [(row["name"], row["date"], row["state"], bool(row["id"])) for row in rows]


def on_calendar(client, headers):
    rows = client.get("/api/calendar/shows", headers=headers).json()
    return [(row["id"], row["day"], row["state"], row["calendar_event_id"]) for row in rows]


def test_a_show_from_the_calendar_is_one_event_filled_in(client, headers):
    event_id = added(client, headers, **SHOW)
    assert listed(client, headers) == [("TEST Novi", DAY, "planned", False)]
    show_id = show_of(client, headers, event_id)
    assert show_of(client, headers, event_id) == show_id  # pressed twice
    show = client.get(f"{SHOWS}/{show_id}", headers=headers).json()
    assert (show["name"], show["show_date"], show["place"], show["state"]) == ("TEST Novi", DAY, "TEST hall", "planned")
    assert listed(client, headers) == [("TEST Novi", DAY, "planned", True)]
    assert on_calendar(client, headers) == [(show_id, DAY, "planned", event_id)]


def test_moving_or_deleting_the_event_takes_the_planned_show_along_but_never_a_started_one(client, headers):
    event_id = added(client, headers, **SHOW)
    show_id = show_of(client, headers, event_id)
    moved = SHOW | {"start_date": "2027-01-10", "title": "TEST Novi 2"}
    client.patch(f"{EVENTS}/{event_id}", json=moved, headers=headers)
    assert on_calendar(client, headers) == [(show_id, "2027-01-10", "planned", event_id)]
    assert client.get(f"{SHOWS}/{show_id}", headers=headers).json()["name"] == "TEST Novi 2"

    start(client, headers, show_id)
    client.patch(f"{EVENTS}/{event_id}", json=moved | {"start_date": "2027-01-17"}, headers=headers)
    assert on_calendar(client, headers) == [(show_id, "2027-01-10", "open", None)]
    client.delete(f"{EVENTS}/{event_id}", headers=headers)
    assert listed(client, headers) == [("TEST Novi 2", "2027-01-10", "open", True)]


def test_deleting_the_event_drops_a_show_that_was_only_planned(client, headers):
    event_id = added(client, headers, **SHOW)
    show_of(client, headers, event_id)
    client.delete(f"{EVENTS}/{event_id}", headers=headers)
    assert listed(client, headers) == [] and on_calendar(client, headers) == []


def test_changing_or_deleting_the_plan_in_events_does_the_same_to_its_event(client, headers):
    show_id = show_of(client, headers, added(client, headers, **SHOW))
    plan = {"name": "TEST Troy", "show_date": "2027-01-16", "place": "TEST gym"}
    client.put(f"{SHOWS}/{show_id}", json=plan, headers=headers)
    [event] = client.get(EVENTS, headers=headers).json()
    assert (event["title"], event["start_date"], event["location"]) == ("TEST Troy", "2027-01-16", "TEST gym")
    client.delete(f"{SHOWS}/{show_id}", headers=headers)
    assert client.get(EVENTS, headers=headers).json() == []


def test_each_day_of_a_repeating_show_is_a_show_of_its_own(client, headers):
    event_id = added(client, headers, **WEEKLY)
    first = show_of(client, headers, event_id)
    assert listed(client, headers) == [
        ("TEST Novi", DAY, "planned", True),
        ("TEST Novi", "2027-01-16", "planned", False),
    ]
    assert show_of(client, headers, event_id, "2027-01-16") != first
    wrong = client.post(f"{EVENTS}/{event_id}/show", json={"day": "2027-01-15"}, headers=headers)
    assert wrong.status_code == 400
    client.delete(f"{SHOWS}/{first}", headers=headers)
    assert len(client.get(EVENTS, headers=headers).json()) == 1  # the series stays


def test_a_show_planned_in_events_that_is_on_the_calendar_already_is_that_one(client, headers):
    event_id = added(client, headers, **SHOW)
    plan = {"client_id": "test-plan-1", "name": "test novi ", "show_date": DAY}
    show_id = client.post(f"{SHOWS}/plan", json=plan, headers=headers).json()["id"]
    assert on_calendar(client, headers) == [(show_id, DAY, "planned", event_id)]
    other = plan | {"client_id": "test-plan-2", "name": "TEST other"}
    client.post(f"{SHOWS}/plan", json=other, headers=headers)
    assert [row[3] for row in on_calendar(client, headers)] == [event_id, None]


def test_a_stream_is_listed_and_cannot_be_started_as_a_show(client, headers):
    stream = {"title": "TEST stream", "type": "stream", "start_date": str(TODAY + timedelta(days=1))}
    event_id = added(client, headers, **stream)
    assert listed(client, headers) == [("TEST stream", "2027-01-05", "planned", False)]
    refused = client.post(f"{EVENTS}/{event_id}/show", json={"day": "2027-01-05"}, headers=headers)
    assert refused.status_code == 400


def test_the_accountant_cannot_start_a_show(client, headers):
    event_id = added(client, headers, **SHOW)
    accountant = sign_in(client, "test-accountant")
    assert client.post(f"{EVENTS}/{event_id}/show", json={"day": DAY}, headers=accountant).status_code == 403
    assert client.get("/api/calendar/shows", headers=accountant).json() == []
