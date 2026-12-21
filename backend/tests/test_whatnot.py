"""Whatnot shows and after-show results (B3 A, issue 43). Synthetic cards only."""

from datetime import date

import pytest
from conftest import get_user, sign_in

from cardlot.errors import BookkeepingError
from cardlot.models import CardStatus, Channel, ShowResult, ShowStatus
from cardlot.services import purchases, whatnot
from cardlot.services.accounts import PaymentMethod
from cardlot.services.whatnot import CardResult, PickedCard

SHOW_DAY = date(2026, 12, 20)


def stock(session, user, count=3):
    cards = [purchases.NewCard(f"TEST card {n}", 500) for n in range(count)]
    return purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 12, 1),
        reference="TEST stock",
        cards=cards,
        cards_total_cents=500 * count,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    ).cards


def run_show(session, user, cards, results):
    show = whatnot.create_show(session, user, "TEST show", SHOW_DAY, [PickedCard(c.id, 1000) for c in cards])
    return whatnot.record_results(session, user, show, results)


def test_results_move_each_card_the_right_way(session):
    user = get_user(session, "test-approver")
    sold, unsold, cancelled = stock(session, user)
    show = run_show(
        session,
        user,
        [sold, unsold, cancelled],
        [
            CardResult(sold.id, ShowResult.SOLD, 1200, bundle=1),
            CardResult(unsold.id, ShowResult.NO_BIDS),
            CardResult(cancelled.id, ShowResult.CANCELLED),
        ],
    )
    assert show.status == ShowStatus.DONE
    assert (sold.status, sold.sold_channel) == (CardStatus.SOLD, Channel.WHATNOT)
    assert (unsold.status, unsold.times_shown, unsold.location) == (CardStatus.HOLD, 1, "")
    assert (cancelled.status, cancelled.times_shown) == (CardStatus.HOLD, 0)
    assert [row.sold_cents for row in show.cards] == [1200, None, None]


def test_third_showing_without_bids_goes_to_the_bundle_box(session):
    user = get_user(session, "test-approver")
    (card,) = stock(session, user, count=1)
    for _ in range(3):
        run_show(session, user, [card], [CardResult(card.id, ShowResult.NO_BIDS)])
    assert (card.times_shown, card.location, card.status) == (3, whatnot.BUNDLE_BOX, CardStatus.HOLD)


def test_results_must_cover_every_card_once(session):
    user = get_user(session, "test-approver")
    first, second, _ = stock(session, user)
    show = whatnot.create_show(session, user, "TEST show", SHOW_DAY, [PickedCard(first.id, 1000)])
    with pytest.raises(BookkeepingError, match="exactly one result"):
        whatnot.record_results(session, user, show, [CardResult(second.id, ShowResult.CANCELLED)])
    with pytest.raises(BookkeepingError, match="enter its price"):
        whatnot.record_results(session, user, show, [CardResult(first.id, ShowResult.SOLD)])
    whatnot.record_results(session, user, show, [CardResult(first.id, ShowResult.CANCELLED)])
    with pytest.raises(BookkeepingError, match="already saved"):
        whatnot.record_results(session, user, show, [CardResult(first.id, ShowResult.CANCELLED)])


def test_sold_card_cannot_be_picked_again(session):
    user = get_user(session, "test-approver")
    (card,) = stock(session, user, count=1)
    run_show(session, user, [card], [CardResult(card.id, ShowResult.SOLD, 900)])
    with pytest.raises(BookkeepingError, match="cannot be sold"):
        whatnot.create_show(session, user, "TEST again", SHOW_DAY, [PickedCard(card.id, 1000)])


def test_shows_over_http(client):
    headers = sign_in(client, "test-approver")
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": "TEST Rookie", "price_cents": 1500}],
        "cards_total_cents": 1500,
        "payment": {"method": "bank"},
    }
    card_id = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"][0]["id"]
    body = {"name": "TEST show", "show_date": "2026-12-20", "cards": [{"card_id": card_id, "listed_cents": 2000}]}
    created = client.post("/api/whatnot/shows", json=body, headers=headers)
    assert created.status_code == 201
    show_id = created.json()["id"]
    assert [s["id"] for s in client.get("/api/whatnot/shows?status=open", headers=headers).json()] == [show_id]

    results = {"results": [{"card_id": card_id, "result": "no_bids"}]}
    saved = client.post(f"/api/whatnot/shows/{show_id}/results", json=results, headers=headers).json()
    assert saved["status"] == "done" and saved["cards"][0]["card"]["times_shown"] == 1
    assert client.get("/api/whatnot/shows?status=open", headers=headers).json() == []
    assert client.get("/api/whatnot/shows/999", headers=headers).status_code == 404
