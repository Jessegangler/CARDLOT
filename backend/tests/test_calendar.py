"""The business calendar on the server (#150). Made-up events only."""

import json
from datetime import date
from types import SimpleNamespace

import pytest
from conftest import sign_in

from cardlot.services.calendar_events import days_between

URL = "/api/calendar/events"
# The days frontend/src/features/calendar/events.ts gives for the same events, from 2025 to 2027 (first 12 each).
SCREEN_DAYS = json.loads(
    '{"weekly":[20261203,20261207,20261210,20261214,20261217,20261221,20261224,20261228,20261231,20270104,'
    '20270107,20270111],"biweekly":[20261202,20261216,20261230],"monthly":[20260131,20260331,20260531,20260731],'
    '"quarterly":[20261115,20270215,20270515,20270815,20271115],"yearly":[20250301,20260301,20270301]}'
)


def rule(**fields):
    return SimpleNamespace(**{"weekdays": [], "stop": "never", "stop_date": None, "stop_count": None, **fields})


@pytest.mark.parametrize(
    ("name", "event"),
    [
        ("weekly", rule(start_date=date(2026, 12, 1), repeat="weekly", weekdays=[1, 4])),
        ("biweekly", rule(start_date=date(2026, 12, 2), repeat="biweekly", weekdays=[3], stop="count", stop_count=3)),
        ("monthly", rule(start_date=date(2026, 1, 31), repeat="monthly", stop="date", stop_date=date(2026, 7, 31))),
        ("quarterly", rule(start_date=date(2026, 11, 15), repeat="quarterly")),
        ("yearly", rule(start_date=date(2025, 3, 1), repeat="yearly")),
    ],
)
def test_the_server_gives_the_same_days_as_the_screen(name, event):
    days = days_between(event, date(2025, 1, 1), date(2027, 12, 31))[:12]
    assert [int(day.strftime("%Y%m%d")) for day in days] == SCREEN_DAYS[name]


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


EVENT = {
    "title": "TEST card show",
    "type": "show",
    "start_date": "2026-12-05",
    "start_time": "09:00",
    "end_time": "15:00",
    "repeat": "monthly",
    "stop": "count",
    "stop_count": 3,
    "location": "TEST hall",
    "reminders": [{"username": "", "minutes_before": 1440}, {"username": "test-approver", "minutes_before": 60}],
}


def test_an_event_with_a_repeat_a_stop_and_reminders_is_kept(client, headers):
    made = client.post(URL, json=EVENT, headers=headers)
    assert made.status_code == 201, made.text
    [kept] = client.get(URL, headers=sign_in(client, "test-accountant")).json()
    assert {key: kept[key] for key in EVENT} == EVENT
    changed = client.patch(f"{URL}/{kept['id']}", json={**EVENT, "all_day": True, "reminders": []}, headers=headers)
    assert (changed.json()["start_time"], changed.json()["reminders"]) == ("", [])
    assert client.delete(f"{URL}/{kept['id']}", headers=headers).json() == {"deleted": True}
    assert client.get(URL, headers=headers).json() == []
    assert client.delete(f"{URL}/{kept['id']}", headers=headers).status_code == 404


@pytest.mark.parametrize(
    ("change", "says"),
    [
        ({"title": " "}, "Give the event a name"),
        ({"type": "party"}, "type is one of"),
        ({"repeat": "weekly", "weekdays": []}, "Pick the weekdays"),
        ({"stop": "date", "stop_date": "2026-12-01"}, "before it starts"),
        ({"stop_count": 0}, "from 1 to 999"),
        ({"start_time": "9am"}, "HH:MM"),
        ({"reminders": [{"minutes_before": -5}]}, "0 minutes to 60 days"),
    ],
)
def test_what_the_calendar_refuses(client, headers, change, says):
    refused = client.post(URL, json={**EVENT, **change}, headers=headers)
    assert refused.status_code == 400 and says in refused.json()["detail"]


def test_the_accountant_only_reads_and_strangers_see_nothing(client):
    accountant = sign_in(client, "test-accountant")
    assert client.post(URL, json=EVENT, headers=accountant).status_code == 403
    assert client.get(URL).status_code == 401


# Reminders in the bell (#150)


def _notices(client, username):
    return client.get("/api/notifications", headers=sign_in(client, username)).json()


def test_a_reminder_shows_once_for_its_partner_and_again_on_the_next_repeat(client, headers):
    from datetime import UTC, datetime

    from cardlot.services.calendar_events import announce_reminders

    body = {
        **EVENT,
        "repeat": "weekly",
        "weekdays": [6],  # Saturdays
        "stop": "never",
        "start_date": "2026-12-05",
        "reminders": [{"username": "test-approver", "minutes_before": 60}],
    }
    assert client.post(URL, json=body, headers=headers).status_code == 201
    with client.app.state.session_factory() as session:
        early = datetime(2026, 12, 12, 12, 30, tzinfo=UTC)  # 7:30 AM in Michigan; the show starts at 9
        due = datetime(2026, 12, 12, 13, 0, tzinfo=UTC)  # 8 AM: an hour before
        assert announce_reminders(session, early) == 0
        assert announce_reminders(session, due) == 1
        assert announce_reminders(session, due) == 0  # once, even after a restart
        assert announce_reminders(session, datetime(2026, 12, 19, 13, 30, tzinfo=UTC)) == 1  # the next Saturday
        session.commit()
    titles = [notice["title"] for notice in _notices(client, "test-approver")]
    assert titles[-1] == "TEST card show: today at 9:00 AM, TEST hall"
    assert not [notice for notice in _notices(client, "test-accountant") if "TEST card show" in notice["title"]]


def test_a_reminder_that_came_due_while_the_app_was_off_shows_at_the_next_start(client, headers):
    from datetime import UTC, datetime

    from cardlot.services.calendar_events import announce_reminders

    body = {**EVENT, "repeat": "none", "start_date": "2026-12-12", "reminders": [{"minutes_before": 1440}]}
    client.post(URL, json=body, headers=headers)
    with client.app.state.session_factory() as session:
        assert announce_reminders(session, datetime(2026, 12, 12, 20, 0, tzinfo=UTC)) == 1  # late, but the same day
        assert announce_reminders(session, datetime(2026, 12, 20, 20, 0, tzinfo=UTC)) == 0
