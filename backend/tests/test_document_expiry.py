"""Papers that expire, their reminders, and Renew (issue 234). Everything here is made up."""

from datetime import date, timedelta

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import JournalEntry, Notification, Role
from cardlot.services import document_expiry
from cardlot.services.auth import create_user

PDF = b"%PDF-1.4\n% TEST paper\n"
TAX, INSURANCE = "Tax and licenses", "Insurance"
TODAY = date(2026, 12, 1)
YEARLY = {"expires_on": "2026-12-31", "renews_every_months": 12, "renewal_cost_cents": 5000}


@pytest.fixture(autouse=True)
def today(monkeypatch):
    monkeypatch.setattr(document_expiry, "business_today", lambda: TODAY)


@pytest.fixture
def partner(client):
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    return sign_in(client, "test-partner")


def upload(client, headers, folder=TAX, name="TEST license.pdf", **expiry):
    form = {"folder": folder, **expiry}
    return client.post("/api/documents", files={"file": (name, PDF)}, data=form, headers=headers)


def renew(client, headers, document_id, expires_on="2027-12-31", cost_cents=0):
    form = {"expires_on": expires_on, "cost_cents": cost_cents}
    files = {"file": ("TEST license 2027.pdf", PDF)}
    return client.post(f"/api/documents/{document_id}/renew", files=files, data=form, headers=headers)


def remind(client, *days):
    """The reminder's words for each of these days that gave one."""
    said = []
    with session_scope(client.app.state.session_factory) as session:
        for day in days:
            count = document_expiry.announce_expiring(session, day)
            titles = list(session.scalars(select(Notification.title).order_by(Notification.id)))
            said += titles[len(titles) - count :]
    return said


def every_day(first, last):
    return [first + timedelta(days=each) for each in range((last - first).days + 1)]


def test_one_reminder_at_each_point_and_none_after_renewing(client, partner):
    saved = upload(client, partner, **YEARLY).json()
    assert (saved["days_left"], saved["next_expires_on"]) == (30, "2027-12-31")
    # Looked at every day, and twice a day: 60, 30 and 7 days before, on the day, and nothing after it.
    days = every_day(date(2026, 10, 1), date(2027, 1, 20))
    assert remind(client, *sorted(days * 2)) == [
        "TEST license.pdf expires in 60 days",
        "TEST license.pdf expires in 30 days",
        "TEST license.pdf expires in 7 days",
        "TEST license.pdf expires today",
    ]
    assert len(client.get("/api/notifications", headers=partner).json()) == 4

    renewed = renew(client, partner, saved["id"], cost_cents=6000).json()
    assert remind(client, *every_day(date(2027, 1, 20), date(2027, 10, 31))) == []
    assert remind(client, date(2027, 11, 1)) == ["TEST license 2027.pdf expires in 60 days"]

    # The old one keeps its own date and cost; the settings carry on; nothing reached the books.
    assert (renewed["expires_on"], renewed["renewal_cost_cents"]) == ("2027-12-31", 6000)
    assert renewed["renews_every_months"] == 12
    [earlier] = renewed["earlier_versions"]
    assert (earlier["id"], earlier["expires_on"], earlier["renewal_cost_cents"]) == (saved["id"], "2026-12-31", 5000)
    page = client.get("/api/audit-log", params={"area": "Documents"}, headers=partner).json()
    assert [event["text"] for event in page["events"]][0] == (
        "Renewed the document TEST license 2027.pdf in Tax and licenses, now expires December 31, 2027, cost $60.00"
    )
    assert len(page["events"]) == 3  # added, its date, renewed
    with session_scope(client.app.state.session_factory) as session:
        assert session.scalars(select(JournalEntry)).all() == []


def test_after_days_off_only_the_latest_missed_reminder_comes(client, partner):
    upload(client, partner, **YEARLY)
    assert remind(client, date(2026, 12, 28), date(2026, 12, 29)) == ["TEST license.pdf expires in 3 days"]
    assert remind(client, date(2027, 1, 3), date(2027, 1, 4)) == ["TEST license.pdf expired 3 days ago"]


def test_a_plain_new_version_keeps_the_settings_and_doesnt_remind_again(client, partner):
    saved = upload(client, partner, **YEARLY, renew_at="https://example.com/renew").json()
    assert len(remind(client, TODAY)) == 1
    files = {"file": ("TEST clearer scan.pdf", PDF)}
    newer = client.post(f"/api/documents/{saved['id']}/versions", files=files, headers=partner).json()
    for kept in ("expires_on", "renews_every_months", "renewal_cost_cents", "renew_at"):
        assert newer[kept] == saved[kept]
    assert remind(client, TODAY) == []
    assert remind(client, date(2026, 12, 24)) == ["TEST clearer scan.pdf expires in 7 days"]


def test_no_reminder_once_the_date_or_the_paper_is_gone(client, partner):
    undated, deleted = (upload(client, partner, **YEARLY).json()["id"] for _ in range(2))
    cleared = client.put(f"/api/documents/{undated}/expiry", json={"renewal_cost_cents": 5000}, headers=partner)
    assert cleared.json()["expires_on"] is None and cleared.json()["renewal_cost_cents"] is None
    client.delete(f"/api/documents/{deleted}", headers=partner)
    assert remind(client, *every_day(date(2026, 10, 1), date(2027, 1, 20))) == []
    assert client.get("/api/documents/expiring", headers=partner).json() == []

    # Any document can get a date later, and a corrected date starts its reminders over.
    client.put(f"/api/documents/{undated}/expiry", json={"expires_on": "2026-12-31"}, headers=partner)
    assert len(remind(client, TODAY)) == 1
    client.put(f"/api/documents/{undated}/expiry", json={"expires_on": "2027-01-30"}, headers=partner)
    assert remind(client, TODAY) == ["TEST license.pdf expires in 60 days"]


def test_the_accountant_sees_two_folders_no_reminders_and_changes_nothing(client, partner):
    accountant = sign_in(client, "test-accountant")
    tax = upload(client, partner, **YEARLY).json()
    upload(client, partner, INSURANCE, "TEST policy.pdf", **YEARLY)
    assert len(remind(client, TODAY)) == 2
    assert len(client.get("/api/documents/expiring", headers=partner).json()) == 2
    assert [each["id"] for each in client.get("/api/documents/expiring", headers=accountant).json()] == [tax["id"]]
    assert client.get("/api/notifications", headers=accountant).json() == []
    assert len(client.get("/api/notifications", headers=sign_in(client, "test-approver")).json()) == 2
    assert renew(client, accountant, tax["id"]).status_code == 403
    assert client.put(f"/api/documents/{tax['id']}/expiry", json={}, headers=accountant).status_code == 403


@pytest.mark.parametrize(
    ("expires", "months", "following"),
    [
        ("2026-12-31", 12, "2027-12-31"),
        ("2028-02-29", 12, "2029-02-28"),
        ("2028-02-29", 48, "2032-02-29"),
        ("2027-01-31", 1, "2027-02-28"),
        ("2024-06-15", 12, "2027-06-15"),  # renewed years late
    ],
)
def test_the_next_date_that_is_suggested(client, partner, expires, months, following):
    assert (
        upload(client, partner, expires_on=expires, renews_every_months=months).json()["next_expires_on"] == following
    )


@pytest.mark.parametrize(
    "wrong",
    [
        {"renew_at": "javascript:alert(1)"},
        {"renew_at": "www.example.com"},
        {"expires_on": "0202-12-31"},
        {"renews_every_months": 0},
        {"renewal_cost_cents": -1},
    ],
)
def test_what_is_refused_keeps_no_file(client, partner, wrong):
    assert upload(client, partner, **{**YEARLY, **wrong}).status_code == 400
    assert client.get("/api/documents", headers=partner).json()["documents"] == []


def test_renewing_needs_a_later_date(client, partner):
    saved = upload(client, partner, **YEARLY).json()
    assert renew(client, partner, saved["id"], expires_on="2026-12-31").status_code == 400
