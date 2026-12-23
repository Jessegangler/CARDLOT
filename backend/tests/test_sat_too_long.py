"""Cards that sat unsold too long (#264). Made-up cards only."""

from datetime import date

import pytest
from conftest import sign_in

from cardlot.db import session_scope
from cardlot.models import Card, CardStatus
from cardlot.services.sat_too_long import USUAL_SEASONS, Season, age, sat_too_long

SEASONS = {sport: Season(*days) for sport, days in USUAL_SEASONS.items()}


@pytest.mark.parametrize(
    ("bought", "sport", "today", "too_long"),
    [
        (date(2025, 8, 15), "Football", date(2026, 6, 1), False),  # the off-season before
        (date(2025, 8, 15), "Football", date(2026, 11, 10), True),  # the middle of the 2026 season
        (date(2025, 10, 1), "Football", date(2026, 11, 10), False),  # bought mid-season: waits for 2027
        (date(2025, 10, 1), "Football", date(2027, 11, 10), True),
        (date(2025, 9, 1), "Basketball", date(2026, 12, 20), False),  # a season over New Year
        (date(2025, 9, 1), "Basketball", date(2027, 1, 20), True),
        (date(2025, 1, 1), "Golf", date(2025, 12, 31), False),  # no season: 365 days
        (date(2025, 1, 1), "Golf", date(2026, 1, 1), True),
        (date(2025, 1, 1), "", date(2026, 1, 1), True),  # no sport
    ],
)
def test_when_a_card_has_sat_too_long(bought, sport, today, too_long):
    assert age(bought, sport, today, SEASONS, 365).too_long is too_long


def test_it_says_days_and_seasons():
    assert age(date(2025, 8, 15), "Football", date(2026, 11, 10), SEASONS, 365).words() == (
        "Owned 452 days, through 1 full season"
    )
    assert age(date(2025, 1, 1), "Golf", date(2026, 1, 1), SEASONS, 365).words() == "Owned 365 days"


def add(client, bought, lot="TEST show", sport="Golf", status=CardStatus.HOLD, **more):
    with session_scope(client.app.state.session_factory) as session:
        count = session.query(Card).count() + 1
        card = Card(
            serial=f"CL-{count:06d}",
            description="TEST card",
            cost_cents=5000,
            purchase_date=bought,
            lot=lot,
            sport=sport,
            status=status,
            **more,
        )
        session.add(card)
        session.flush()
        return card.id


def test_cards_bought_together_are_one_alert_and_cheap_ones_are_marked(client):
    old = date(2024, 1, 5)
    together = [add(client, old) for _ in range(3)]
    add(client, old, status=CardStatus.SOLD)
    add(client, old, status=CardStatus.AT_GRADER)
    add(client, None)
    add(client, old, lot="Low-value binders")
    cheap = add(client, date(2024, 2, 1), lot="TEST cheap", listed_price_cents=500, status=CardStatus.LISTED)
    add(client, date(2026, 12, 1))  # too new
    with client.app.state.session_factory() as session:
        found = sat_too_long(session, date(2026, 12, 22))
        assert [(each.card_ids, each.cheap) for each in found] == [(together, False), ([cheap], True)]
        assert sat_too_long(session, date(2026, 12, 22), cheap_cents=400)[1].cheap is False
        assert sat_too_long(session, date(2024, 12, 22), no_season_days=300)[0].card_ids == together


def test_a_season_can_be_changed(client):
    headers = sign_in(client, "test-approver")
    card_id = add(client, date(2025, 8, 15), sport="Football")
    with client.app.state.session_factory() as session:
        assert sat_too_long(session, date(2026, 12, 1))[0].card_ids == [card_id]
    seasons = client.get("/api/sabo/seasons", headers=headers).json()
    assert {"sport": "Football", "start_month": 9, "start_day": 4, "end_month": 1, "end_day": 4} in seasons
    body = {"sport": "Football", "start_month": 3, "start_day": 1, "end_month": 4, "end_day": 1}
    assert client.put("/api/sabo/seasons", json=body, headers=headers).status_code == 200
    with client.app.state.session_factory() as session:
        assert sat_too_long(session, date(2026, 12, 1)) == []  # now the next season's middle is March 2027
    bad = client.put("/api/sabo/seasons", json={**body, "end_day": 31, "end_month": 2}, headers=headers)
    assert bad.status_code == 400
    accountant = sign_in(client, "test-accountant")
    assert client.put("/api/sabo/seasons", json=body, headers=accountant).status_code == 403


def test_sabo_counts_purchases_and_cheap_cards_apart(client):
    from cardlot.services.sabo_watches import BY_KEY

    old = date(2024, 1, 5)
    for _ in range(3):
        add(client, old)
    add(client, date(2024, 2, 1), lot="TEST cheap", listed_price_cents=500, group_count=4)
    today = date(2026, 12, 22)
    with client.app.state.session_factory() as session:
        assert BY_KEY["sat_too_long"].count(session, today, 365) == 1
        assert BY_KEY["sat_too_long_cheap"].count(session, today, 20) == 4
        assert BY_KEY["sat_too_long"].count(session, date(2024, 6, 1), 365) == 0
        assert BY_KEY["sat_too_long"].count(session, date(2024, 6, 1), 100) == 1


def sabo_notices(client):
    from sqlalchemy import select

    from cardlot.models import Notification

    with client.app.state.session_factory() as session:
        sales = select(Notification).where(Notification.kind == "sabo_sales").order_by(Notification.id)
        return [n.title for n in session.scalars(sales)]


def check(client, today):
    from cardlot.services.sabo_watches import run_checks

    with session_scope(client.app.state.session_factory) as session:
        run_checks(session, today)


def bell_on(client, headers, key, **more):
    assert client.patch(f"/api/sabo/watches/{key}", json={"bell": True, **more}, headers=headers).status_code == 200


def test_cards_bought_together_ring_once_and_cheap_ones_only_on_mondays(client):
    headers = sign_in(client, "test-approver")
    bell_on(client, headers, "sat_too_long")
    bell_on(client, headers, "sat_too_long_cheap")
    old = date(2024, 1, 5)
    for _ in range(3):
        add(client, old, lot="TEST show")
    add(client, old, lot="TEST show", status=CardStatus.SOLD)
    add(client, date(2024, 2, 1), lot="TEST cheap", listed_price_cents=500, group_count=4)
    tuesday, monday = date(2026, 12, 22), date(2026, 12, 28)
    check(client, tuesday)
    assert sabo_notices(client) == ["Sabo: 3 of the 4 cards from TEST show (January 2024) haven't sold"]
    add(client, old, lot="TEST show")  # one more card of the same purchase crossing later: no second notice
    check(client, tuesday)
    check(client, monday)
    check(client, monday)
    assert sabo_notices(client)[1:] == ["Sabo: 4 cards under $20 have sat too long"]


def test_several_purchases_at_one_check_are_one_notice_and_the_lines_can_change(client):
    headers = sign_in(client, "test-approver")
    bell_on(client, headers, "sat_too_long")
    add(client, date(2024, 1, 5), lot="TEST one")
    add(client, date(2024, 3, 5), lot="TEST two", listed_price_cents=900)
    today = date(2026, 12, 22)
    from cardlot.services.sabo_watches import BY_KEY

    with client.app.state.session_factory() as session:
        assert BY_KEY["sat_too_long"].count(session, today, None) == 1  # TEST two is under $20
    bell_on(client, headers, "sat_too_long_cheap", number=5)
    with client.app.state.session_factory() as session:
        assert BY_KEY["sat_too_long"].count(session, today, None) == 2
    check(client, today)
    assert sabo_notices(client) == ["Sabo: 2 purchases have cards that sat unsold too long"]
    with client.app.state.session_factory() as session:
        assert BY_KEY["sat_too_long"].count(session, date(2024, 12, 1), 300) == 1


def test_the_opened_list_names_each_card_with_a_suggestion(client):
    headers = sign_in(client, "test-approver")
    old = date(2024, 1, 5)
    add(client, old, lot="TEST show")
    add(client, old, lot="TEST show", status=CardStatus.LISTED, listed_price_cents=4000)
    add(client, old, lot="TEST show", times_shown=2)
    [found] = client.get("/api/sabo/sat-too-long", headers=headers).json()
    assert found["words"] == "3 cards from TEST show (January 2024) haven't sold"
    assert [(row["suggestion"], row["price_cents"]) for row in found["rows"]] == [
        ("List it, or take it to a show", 5000),
        ("Try a lower price", 4000),
        ("Try a card show", 5000),
    ]
    assert found["rows"][0]["owned"].startswith("Owned ")


def test_a_watch_opens_exactly_its_cards(client):
    """People change prices in bulk from here, so no other card may be among them."""
    from cardlot.services.sabo_watches import WATCHES

    headers = sign_in(client, "test-approver")
    old, other = date(2024, 1, 5), date(2024, 2, 5)
    ours = [add(client, old), add(client, old)]
    second = add(client, other)
    add(client, date.today())

    def opened(**asked):
        found = client.get("/api/inventory/cards", params=asked, headers=headers)
        return sorted(card["id"] for card in found.json())

    first = client.get("/api/sabo/sat-too-long", headers=headers).json()[0]
    watch = "sat_too_long_cheap" if first["cheap"] else "sat_too_long"
    assert opened(watch=watch) == sorted([*ours, second])
    assert opened(watch=watch, watch_bought=first["purchase_date"], watch_lot=first["lot"]) == sorted(ours)
    assert client.get("/api/inventory/cards", params={"watch": "TEST"}, headers=headers).status_code == 404
    for each in WATCHES:
        if each.cards:
            assert client.get("/api/inventory/cards", params={"watch": each.key}, headers=headers).status_code == 200


def test_a_season_may_start_on_february_29():
    assert Season(2, 29, 4, 1).starting_in(2027)[0] == date(2027, 2, 28)
