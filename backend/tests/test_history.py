"""History: the audit log in plain words, with its filters and paging (services/history.py)."""

import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from conftest import get_user
from fastapi.testclient import TestClient

import cardlot
from cardlot import audit
from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.models import AuditLog
from cardlot.services import history, purchases
from cardlot.services.accounts import PaymentMethod
from cardlot.services.history import HistoryFilter

DAY = date(2026, 12, 15)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def texts(session, limit=50, before_id=None, **wanted):
    return [event.text for event in history.find(session, HistoryFilter(**wanted), limit, before_id).events]


def test_a_purchase_reads_as_a_purchase(session, approver):
    purchases.record_purchase(
        session,
        approver,
        entry_date=DAY,
        reference="TEST purchase",
        cards=[purchases.NewCard("TEST card", 1000, 1)],
        cards_total_cents=1000,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    )
    newest = history.find(session, HistoryFilter(), 1).events[0]
    assert (newest.who, newest.area, newest.text) == ("test-approver", "Purchases", "Posted TEST purchase")


def test_search_finds_details_people_and_the_words_shown(session, approver):
    audit.log(session, approver, "card.edit", "card", 1, "CL-000001; team: a -> b")
    audit.log(session, None, "feed.live", "account", 1, "3 lines from the bank")
    session.flush()
    assert texts(session, search="cl-000001") == ["Changed CL-000001; team: a -> b"]
    assert texts(session, search="changed") == ["Changed CL-000001; team: a -> b"]
    assert texts(session, search="cardlot") == ["Received 3 lines from the bank"]
    assert texts(session, search="100%") == []


def test_filters_by_person_and_area_and_counts_every_area(session, approver):
    audit.log(session, approver, "task.add", "task", 1, "TEST task")
    audit.log(session, None, "card.photo", "card", 1, "CL-000001 front")
    session.flush()
    assert texts(session, who="CARDLOT") == ["Added a photo: CL-000001 front"]
    page = history.find(session, HistoryFilter(area="Tasks"), 50)
    assert ([event.text for event in page.events], page.total) == (["Added the task TEST task"], 1)
    assert page.area_counts == {"Tasks": 1, "Inventory": 1}
    assert page.people == ["CARDLOT", "test-approver"]


def test_dates_and_paging(session, approver):
    noon = datetime(2026, 12, 15, 12, tzinfo=UTC)
    for hour in range(4):
        session.add(AuditLog(username="test", action="task.add", detail=str(hour), at=noon + timedelta(hours=hour)))
    session.flush()
    assert texts(session, since=noon + timedelta(hours=1), until=noon + timedelta(hours=3)) == [
        "Added the task 2",
        "Added the task 1",
    ]
    first = history.find(session, HistoryFilter(), 3)
    assert (len(first.events), first.total) == (3, 4)
    assert texts(session, before_id=first.events[-1].id) == ["Added the task 0"]


def test_an_action_without_words_still_shows(session, approver):
    audit.log(session, approver, "robot.dance_now", "robot", 1)
    audit.log(session, approver, "low_value.binder", "low_value_move", 1, "200 cards, 1000 cents")
    session.flush()
    assert texts(session) == ["Made a binder: 200 cards, $10.00", "Robot dance now"]


def test_every_action_in_the_code_has_words():
    code = "".join(path.read_text() for path in Path(cardlot.__file__).parent.rglob("*.py"))
    actions = set(re.findall(r'audit\.log\(\s*session,\s*\w+,\s*"([a-z_.]+)"', code))
    known = {*history.ENTRY_WORDS, *history.WORDINGS, *history.LEFT_OUT_ACTIONS}
    assert len(actions) > 30 and actions <= known


def test_the_endpoint_needs_a_sign_in_and_leaves_out_the_automatic_one(tmp_path):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", sign_in_required=False)
    client = TestClient(app, client=("127.0.0.1", 50000), headers={"Host": "localhost:5173"})
    assert client.get("/api/audit-log").status_code == 401
    token = client.post("/api/auth/auto-sign-in").json()["token"]
    with session_scope(app.state.session_factory) as session:
        audit.log(session, None, "task.add", "task", 1, "TEST task")
    headers = {"Authorization": f"Bearer {token}"}
    page = client.get("/api/audit-log", params={"since": "2026-01-01T00:00:00-05:00"}, headers=headers).json()
    assert page["events"][0]["text"] == "Added the task TEST task"
    assert not any("sign in" in event["text"].lower() for event in page["events"])
    assert client.get("/api/audit-log", params={"limit": 0}, headers=headers).status_code == 422
