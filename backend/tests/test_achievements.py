"""Achievements (#202, part 5). Made-up names only."""

from datetime import UTC, date, datetime

import pytest
from conftest import sign_in

from cardlot import audit
from cardlot.models import Account, AuditLog, FeedLine, FeedLineStatus, Notification, User
from cardlot.services.achievements import announce, period_of

TODAY = date(2026, 12, 22)


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def steps(client, username, action, how_many, at=datetime(2026, 12, 22, 15, tzinfo=UTC), object_id=""):
    with client.app.state.session_factory() as session:
        user = session.query(User).filter_by(username=username).one() if username else None
        for _ in range(how_many):
            audit.log(session, user, action, "thing", object_id)
        session.flush()
        session.query(AuditLog).filter(AuditLog.action == action).update({"at": at})
        session.commit()


def test_periods():
    assert period_of("day", TODAY) == ("2026-12-22", TODAY, TODAY)
    assert period_of("week", TODAY) == ("2026-W52", date(2026, 12, 21), date(2026, 12, 27))
    assert period_of("month", TODAY) == ("2026-12", date(2026, 12, 1), date(2026, 12, 31))


def test_a_partner_reaching_it_is_said_once_per_period(client, headers):
    body = {"name": "Card machine", "step": "card.edit", "target": 3, "per": "day"}
    made = client.post("/api/achievements", json=body, headers=headers)
    assert made.status_code == 201, made.text
    steps(client, "test-approver", "card.edit", 2)
    steps(client, None, "card.edit", 5)  # the app by itself doesn't count
    with client.app.state.session_factory() as session:
        assert announce(session, TODAY) == 0
    steps(client, "test-approver", "card.edit", 3)
    with client.app.state.session_factory() as session:
        assert announce(session, TODAY) == 1
        assert announce(session, TODAY) == 0
        session.commit()
        [notice] = session.query(Notification).filter_by(kind="achievements").all()
        assert notice.title == "test-approver reached Card machine: 5 cards changed"
        assert announce(session, date(2026, 12, 23)) == 0  # a new day: nothing done yet


def test_an_unmatched_bank_line_does_not_count(client, headers):
    client.post(
        "/api/achievements",
        json={"name": "Reconciler", "step": "feed.reconcile", "target": 1, "per": "week"},
        headers=headers,
    )
    with client.app.state.session_factory() as session:
        account_id = session.query(Account).first().id
        line = FeedLine(
            account_id=account_id,
            line_date=TODAY,
            amount_cents=100,
            description="TEST",
            dedup_key="TEST-1",
            status=FeedLineStatus.UNMATCHED,
        )
        session.add(line)
        session.commit()
        line_id = line.id
    steps(client, "test-approver", "feed.reconcile", 1, object_id=line_id)
    progress = client.get("/api/achievements/progress", headers=headers).json()
    assert progress == []


def test_what_can_be_counted_and_who_may_change_it(client, headers):
    assert "cards.import" not in client.get("/api/achievements/steps", headers=headers).json()
    bad = client.post(
        "/api/achievements", json={"name": "X", "step": "cards.import", "target": 1, "per": "day"}, headers=headers
    )
    assert bad.status_code == 400
    accountant = sign_in(client, "test-accountant")
    body = {"name": "X", "step": "entry.post", "target": 1, "per": "day"}
    assert client.post("/api/achievements", json=body, headers=accountant).status_code == 403
    made = client.post("/api/achievements", json=body, headers=headers).json()
    assert client.delete(f"/api/achievements/{made['id']}", headers=headers).json() == {"removed": True}
    assert client.get("/api/achievements", headers=headers).json() == []
