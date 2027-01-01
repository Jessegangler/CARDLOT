"""What Sabo watches and what it found (issue 202, part 1). Every card, lot and payout here is made up."""

import time
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta

from conftest import get_user, sign_in
from sqlalchemy import delete, func, select, text

from cardlot.db import init_db, session_scope
from cardlot.models import (
    Account,
    AccountKind,
    AuditLog,
    Card,
    CardStatus,
    Channel,
    FeedLine,
    JournalEntry,
    Notification,
    Payout,
    PayoutStatus,
    PeriodLock,
    SaboFinding,
    WhatnotShow,
)
from cardlot.services import sabo_watches

TODAY = date(2026, 12, 22)


def last_month_locked(client):
    """Lock last month (from today's real date too), so the month-end watch stays quiet in tests about others."""
    months = {(day.replace(day=1) - timedelta(days=1)).strftime("%Y-%m") for day in (TODAY, date.today())}
    add(client, *(PeriodLock(month=month) for month in months))


def add(client, *rows):
    with session_scope(client.app.state.session_factory) as session:
        session.add_all(rows)


def listed(serial, days_ago, price=1000):
    return Card(
        serial=serial,
        description=f"TEST {serial}",
        status=CardStatus.LISTED,
        listed_date=TODAY - timedelta(days=days_ago),
        listed_price_cents=price,
        purchase_date=TODAY - timedelta(days=days_ago + 30),  # never owned so long that another watch finds it too
        lot="TEST lot",
        assigned_to="Jesse",
    )


def check(client, today=TODAY):
    with session_scope(client.app.state.session_factory) as session:
        new = [row.watch for row in sabo_watches.run_checks(session, today)]
        lines = {
            item.watch.key: item.text
            for item in sabo_watches.suggestions(session, get_user(session, "test-approver"), today)
        }
    return new, lines


def test_an_empty_database_needs_nothing_and_says_when_it_looked(client):
    last_month_locked(client)
    new, lines = check(client)
    assert new == [] and lines == {}
    headers = sign_in(client, "test-approver")
    answer = client.get("/api/sabo/suggestions", headers=headers).json()
    assert answer["suggestions"] == [] and answer["last_checked"] is not None


def test_one_line_per_watch_with_a_count_and_the_number_changes_what_is_found(client):
    last_month_locked(client)
    # The answers of the server below go by the real day, so this whole test does.
    since = (date.today() - TODAY).days
    cards = [("CL-000001", 45), ("CL-000002", 31), ("CL-000003", 2)]
    found = [listed(serial, days_ago - since) for serial, days_ago in cards]
    for card in found:
        card.purchase_date = card.listed_date  # a fixed day would make them old stock too, a year later
    add(client, *found)
    new, lines = check(client, date.today())
    assert new == ["listed_too_long"]
    assert lines == {"listed_too_long": "2 listings have sat 30 days or more"}

    headers = sign_in(client, "test-approver")
    changed = client.patch("/api/sabo/watches/listed_too_long", json={"number": 40}, headers=headers)
    assert changed.status_code == 200 and changed.json()["number"] == 40
    texts = [s["text"] for s in client.get("/api/sabo/suggestions", headers=headers).json()["suggestions"]]
    assert texts == ["1 listing has sat 40 days or more"]

    client.patch("/api/sabo/watches/listed_too_long", json={"active": False}, headers=headers)
    assert client.get("/api/sabo/suggestions", headers=headers).json()["suggestions"] == []
    with client.app.state.session_factory() as session:
        details = list(session.scalars(select(AuditLog.detail).where(AuditLog.action == "sabo.watch")))
    assert details == [
        "Listings that have sat a long time: 30 -> 40 days",
        "Listings that have sat a long time: off",
    ]


def test_a_sorted_out_finding_leaves_by_itself_and_comes_back_as_new(client):
    last_month_locked(client)
    add(client, listed("CL-000001", 45))
    assert check(client)[0] == ["listed_too_long"]
    assert check(client)[0] == []  # still true: no second "new"

    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(Card)).one().status = CardStatus.HOLD
    assert check(client) == ([], {})

    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(Card)).one().status = CardStatus.LISTED
    assert check(client)[0] == ["listed_too_long"]
    with client.app.state.session_factory() as session:
        rows = list(session.scalars(select(SaboFinding).order_by(SaboFinding.id)))
    assert [row.resolved_at is not None for row in rows] == [True, False]


def test_a_check_changes_no_cards_entries_or_bank_lines(client):
    with client.app.state.session_factory() as session:
        bank = session.scalars(select(Account).where(Account.kind == AccountKind.ASSET)).first()
    add(
        client,
        listed("CL-000001", 45, price=None),
        Card(serial="CL-000002", description="2025 TEST - Sam Testman #1", status=CardStatus.HOLD, cost_cents=500),
        Card(
            serial="CL-000003",
            description="2025 TEST - Sam Testman #1",
            status=CardStatus.SOLD,
            sold_channel=Channel.WHATNOT,
            sheet_sold_date=TODAY - timedelta(days=30),
            sheet_sold_price_cents=5000,
        ),
        FeedLine(
            account_id=bank.id,
            line_date=TODAY - timedelta(days=20),
            description="TEST bank line",
            amount_cents=-500,
            dedup_key="TEST-1",
        ),
        Payout(
            channel=Channel.EBAY,
            payout_ref="TEST-P1",
            deposit_date=TODAY,
            net_cents=100,
            status=PayoutStatus.DRAFT,
            imported_at=datetime(2026, 12, 1, tzinfo=UTC),
        ),
        WhatnotShow(name="TEST show", show_date=TODAY - timedelta(days=3)),
    )

    def snapshot():
        with client.app.state.session_factory() as session:
            cards = [(c.id, c.status, c.listed_price_cents, c.location) for c in session.scalars(select(Card))]
            lines = [(f.id, f.status) for f in session.scalars(select(FeedLine))]
            entries = session.scalar(select(func.count()).select_from(JournalEntry))
            payouts = [(p.id, p.status) for p in session.scalars(select(Payout))]
            return cards, lines, entries, payouts

    before = snapshot()
    new, lines = check(client)
    assert snapshot() == before
    assert set(new) == {
        "listed_too_long",
        "listed_without_price",
        "hold_unassigned",
        "hold_worth_selling",
        "missing_purchase_facts",
        "bank_lines_waiting",
        "payouts_in_draft",
        "last_month_open",
        "shows_without_results",
    }
    assert lines["bank_lines_waiting"] == "1 bank line has waited more than 7 days to be reconciled"
    assert lines["last_month_open"] == "Last month is still not locked, and it is past the 10th"


def test_last_month_waits_until_after_the_chosen_day(client):
    assert check(client, date(2026, 12, 10))[1] == {}
    assert "last_month_open" in check(client, date(2026, 12, 11))[1]


def test_not_now_hides_a_line_for_a_week(client):
    last_month_locked(client)
    add(client, listed("CL-000001", 45))
    check(client)
    headers = sign_in(client, "test-approver")
    finding = client.get("/api/sabo/suggestions", headers=headers).json()["suggestions"][0]
    hidden = client.post(f"/api/sabo/suggestions/{finding['id']}/not-now", headers=headers)
    assert hidden.status_code == 200 and hidden.json()["suggestions"] == []
    assert "listed_too_long" in check(client, date.today() + timedelta(days=8))[1]


def test_the_accountant_reads_but_changes_nothing(client):
    accountant = sign_in(client, "test-accountant")
    watches = client.get("/api/sabo/watches", headers=accountant).json()
    assert [w["job"] for w in watches][:1] == ["sales"] and len(watches) == len(sabo_watches.WATCHES)
    off = client.patch("/api/sabo/watches/listed_too_long", json={"active": False}, headers=accountant)
    assert off.status_code == 403
    assert client.post("/api/sabo/suggestions/check", headers=accountant).status_code == 403


def test_bad_watches_and_numbers_are_refused(client):
    headers = sign_in(client, "test-approver")
    assert client.patch("/api/sabo/watches/TEST-none", json={"active": False}, headers=headers).status_code == 404
    assert client.patch("/api/sabo/watches/hold_unassigned", json={"number": 5}, headers=headers).status_code == 400
    assert client.patch("/api/sabo/watches/last_month_open", json={"number": 40}, headers=headers).status_code == 400
    for number in (-1, 5000):
        refused = client.patch("/api/sabo/watches/last_month_open", json={"number": number}, headers=headers)
        assert refused.status_code == 400 and refused.json()["detail"].startswith("Pick a number from ")


def test_it_stays_quick_with_thousands_of_cards(client):
    last_month_locked(client)
    add(client, *(listed(f"CL-{n:06d}", n % 90) for n in range(3000)))
    started = time.perf_counter()
    lines = check(client)[1]
    took = time.perf_counter() - started
    print(f"Sabo's check over 3,000 cards took {took * 1000:.0f} ms")
    assert lines["listed_too_long"].startswith("1,980 listings") and took < 5


def notices(client):
    with client.app.state.session_factory() as session:
        return [(n.kind, n.screen, n.title) for n in session.scalars(select(Notification).order_by(Notification.id))]


def draft_payout(imported):
    return Payout(
        channel=Channel.EBAY,
        payout_ref="TEST-P1",
        deposit_date=TODAY,
        net_cents=100,
        status=PayoutStatus.DRAFT,
        imported_at=imported,
    )


def test_a_bell_watch_sends_one_notice_when_found_and_again_only_after_it_came_back(client):
    last_month_locked(client)
    add(client, draft_payout(datetime(2026, 12, 1, tzinfo=UTC)))
    check(client)
    check(client)
    expected = ("sabo_bookkeeping", "payouts", "Sabo: 1 payout has been a draft for more than 3 days")
    assert notices(client) == [expected]

    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(Payout)).one().status = PayoutStatus.POSTED
    check(client)
    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(Payout)).one().status = PayoutStatus.DRAFT
    check(client)
    assert notices(client) == [expected, expected]


def test_ticking_the_bell_on_something_already_found_sends_one_notice(client):
    last_month_locked(client)
    add(client, listed("CL-000001", 45))
    check(client)
    assert notices(client) == []

    headers = sign_in(client, "test-approver")
    client.patch("/api/sabo/watches/listed_too_long", json={"bell": True}, headers=headers)
    add(client, listed("CL-000002", 45))  # the count in the title changes, but it is the same finding
    check(client)
    assert notices(client) == [("sabo_sales", "inventory:listed_too_long", "Sabo: 1 listing has sat 30 days or more")]


def test_a_reworded_source_or_cleared_notices_do_not_ring_again(client, monkeypatch):
    last_month_locked(client)
    add(client, draft_payout(datetime(2026, 12, 1, tzinfo=UTC)))
    check(client)
    assert len(notices(client)) == 1
    reworded = [replace(watch, source=f"TEST {watch.source}") for watch in sabo_watches.WATCHES]
    monkeypatch.setattr(sabo_watches, "WATCHES", reworded)
    check(client)
    assert len(notices(client)) == 1
    with session_scope(client.app.state.session_factory) as session:
        session.execute(delete(Notification))
    check(client)
    assert notices(client) == []


def test_findings_from_before_the_bell_was_remembered_do_not_ring_again(client):
    last_month_locked(client)
    add(client, draft_payout(datetime(2026, 12, 1, tzinfo=UTC)))
    check(client)
    engine = client.app.state.session_factory.kw["bind"]
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE sabo_findings DROP COLUMN rang_at"))
    init_db(engine)  # what every start does
    check(client)
    assert len(notices(client)) == 1


def test_the_bell_is_chosen_per_watch_and_each_person_can_switch_sabos_kinds_off(client):
    last_month_locked(client)
    add(client, listed("CL-000001", 45))
    check(client)
    assert notices(client) == []  # this watch doesn't ring the bell at first

    headers = sign_in(client, "test-approver")
    client.patch("/api/sabo/watches/listed_too_long", json={"active": False}, headers=headers)
    client.patch("/api/sabo/watches/listed_too_long", json={"active": True, "bell": True}, headers=headers)
    assert notices(client) == [("sabo_sales", "inventory:listed_too_long", "Sabo: 1 listing has sat 30 days or more")]
    assert client.get("/api/notifications", headers=headers).json()[0]["kind"] == "sabo_sales"

    labels = [k["label"] for k in client.get("/api/users/me/notification-settings", headers=headers).json()["kinds"]]
    assert labels[-4:] == ["Sabo: sales", "Sabo: acquisitions", "Sabo: bookkeeping", "Sabo: operations"]
    off = {"kinds": [{"kind": "sabo_sales", "shown": False}]}
    client.put("/api/users/me/notification-settings", json=off, headers=headers)
    assert client.get("/api/notifications", headers=headers).json() == []
