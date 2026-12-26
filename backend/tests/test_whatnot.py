"""Whatnot shows and after-show results (B3 A, issue 43). Synthetic cards only."""

from datetime import date

import pytest
from conftest import get_user, sign_in
from sqlalchemy import func, select

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import (
    Card,
    CardStatus,
    Channel,
    JournalEntry,
    LowValueMove,
    LowValueMoveKind,
    Notification,
    Sale,
    SaleItem,
    ShowResult,
    ShowStatus,
)
from cardlot.services import purchases, sabo_watches, whatnot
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
    assert (card.times_shown, card.location, card.status) == (3, "Bundle box", CardStatus.HOLD)


def test_the_business_own_bundle_box_takes_the_cards_already_in_the_old_one(session):
    user = get_user(session, "test-approver")
    boxed, shown, elsewhere = stock(session, user)
    boxed.location, elsewhere.location = "Bundle box", "Shelf"
    with pytest.raises(BookkeepingError, match="already in a place"):
        whatnot.save_bundle_box(session, user, "shelf", 1)

    whatnot.save_bundle_box(session, user, "Dollar bin", 1)
    run_show(session, user, [shown], [CardResult(shown.id, ShowResult.NO_BIDS)])

    session.refresh(boxed)
    assert (boxed.location, shown.location, elsewhere.location) == ("Dollar bin", "Dollar bin", "Shelf")


def test_no_card_goes_into_a_box_the_business_turned_off(session):
    user = get_user(session, "test-approver")
    (card,) = stock(session, user, count=1)
    whatnot.save_bundle_box(session, user, "Bundle box", 0)
    for _ in range(4):
        run_show(session, user, [card], [CardResult(card.id, ShowResult.NO_BIDS)])
    assert (card.times_shown, card.location) == (4, "")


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


def test_a_finished_show_says_which_sold_cards_still_wait_for_the_payout(client):
    headers = sign_in(client, "test-approver")
    url, ids = planned(client, headers, 2)
    results = [{"card_id": card_id, "result": "sold", "sold_cents": 1100} for card_id in ids]
    assert client.post(f"{url}/results", json={"results": results}, headers=headers).status_code == 200
    with session_scope(client.app.state.session_factory) as session:
        paid = SaleItem(card_id=ids[0], price_cents=1100, cost_cents=500)
        session.add(Sale(channel=Channel.WHATNOT, sale_date=date(2027, 1, 5), items=[paid]))
    opened = client.get(url, headers=headers).json()
    assert [(row["sold_cents"], row["in_books"]) for row in opened["cards"]] == [(1100, True), (1100, False)]


def planned(client, headers, count, giveaways=0):
    """A show with ``count`` made-up cards, listed at $30, $20 and $10 in turn."""
    if giveaways:
        with client.app.state.session_factory() as session:
            pool = {"move_date": SHOW_DAY, "cards": giveaways, "cost_cents": 100 * giveaways}
            session.add(LowValueMove(kind=LowValueMoveKind.ADDED, **pool))
            session.commit()
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": f"TEST card {n}", "price_cents": 500} for n in range(count)],
        "cards_total_cents": 500 * count,
        "payment": {"method": "bank"},
    }
    cards = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"]
    picked = [{"card_id": card["id"], "listed_cents": [3000, 2000, 1000][n % 3]} for n, card in enumerate(cards)]
    body = {"name": "TEST show", "show_date": "2026-12-20", "cards": picked, "giveaway_cards": giveaways}
    show = client.post("/api/whatnot/shows", json=body, headers=headers).json()
    return f"/api/whatnot/shows/{show['id']}", [card["id"] for card in cards]


def test_marks_and_giveaways_are_only_notes_that_every_screen_sees(client):
    headers = sign_in(client, "test-approver")
    url, (first, second, third) = planned(client, headers, 3, giveaways=5)

    def everything():
        with client.app.state.session_factory() as session:
            cards = [(c.status, c.cost_cents, c.times_shown, c.location) for c in session.scalars(select(Card))]
            return cards, session.scalar(select(func.count()).select_from(JournalEntry))

    before = everything()
    sold = client.put(f"{url}/cards/{first}/mark", json={"mark": "sold", "sold_cents": 2500}, headers=headers)
    assert sold.status_code == 200, sold.text
    client.put(f"{url}/cards/{second}/mark", json={"mark": "no_bids"}, headers=headers)
    for change in (1, 1, 1, -1):
        client.post(f"{url}/giveaways", json={"change": change}, headers=headers)
    assert everything() == before

    show = client.get(url, headers=headers).json()
    assert [(row["mark"], row["mark_cents"], row["result"]) for row in show["cards"]] == [
        ("sold", 2500, None),
        ("no_bids", None, None),
        (None, None, None),
    ]
    assert (show["giveaway_cards"], show["giveaways_given"], show["status"]) == (5, 2, "open")

    back = client.put(f"{url}/cards/{second}/mark", json={"mark": None}, headers=headers).json()
    assert back["cards"][1]["mark"] is None and back["cards"][1]["marked_at"] is None


def test_the_giveaway_count_stops_at_zero(client):
    headers = sign_in(client, "test-approver")
    url, _ = planned(client, headers, 1)
    assert client.post(f"{url}/giveaways", json={"change": -1}, headers=headers).json()["giveaways_given"] == 0
    assert client.post(f"{url}/giveaways", json={"change": 50}, headers=headers).status_code == 422


def test_a_two_for_one_shares_its_price_and_taking_one_back_frees_both(client):
    headers = sign_in(client, "test-approver")
    url, (first, second, third) = planned(client, headers, 3)
    pair = {"mark": "sold", "sold_cents": 1001, "with_card_id": second}
    rows = client.put(f"{url}/cards/{first}/mark", json=pair, headers=headers).json()["cards"]
    assert [(row["mark_cents"], row["mark_bundle"]) for row in rows] == [(601, 1), (400, 1), (None, None)]
    again = {"mark": "sold", "sold_cents": 500, "with_card_id": second}
    assert client.put(f"{url}/cards/{third}/mark", json=again, headers=headers).status_code == 400
    rows = client.put(f"{url}/cards/{second}/mark", json={"mark": "no_bids"}, headers=headers).json()["cards"]
    assert [(row["mark"], row["mark_bundle"]) for row in rows] == [(None, None), ("no_bids", None), (None, None)]


def test_the_running_order_is_saved(client):
    headers = sign_in(client, "test-approver")
    url, (first, second, third) = planned(client, headers, 3)
    moved = client.put(f"{url}/order", json={"card_ids": [third, first, second]}, headers=headers).json()
    assert [row["card"]["id"] for row in moved["cards"]] == [third, first, second]
    assert client.get(url, headers=headers).json() == moved
    assert client.put(f"{url}/order", json={"card_ids": [third, first]}, headers=headers).status_code == 400


def test_a_bad_mark_or_a_finished_show_is_refused(client):
    headers = sign_in(client, "test-approver")
    url, (card,) = planned(client, headers, 1)
    path = f"{url}/cards/{card}/mark"
    assert client.put(path, json={"mark": "sold"}, headers=headers).status_code == 400
    assert client.put(f"{url}/cards/999/mark", json={"mark": "no_bids"}, headers=headers).status_code == 404
    reader = sign_in(client, "test-accountant")
    assert client.put(path, json={"mark": "no_bids"}, headers=reader).status_code >= 400
    done = {"results": [{"card_id": card, "result": "cancelled"}]}
    assert client.post(f"{url}/results", json=done, headers=headers).status_code == 200
    assert client.put(path, json={"mark": "no_bids"}, headers=headers).status_code == 400
    assert client.post(f"{url}/giveaways", json={"change": 1}, headers=headers).status_code == 400


def test_the_next_show_is_on_the_dashboard_and_gives_one_notice(client):
    headers = sign_in(client, "test-approver")
    planned(client, headers, 2)
    summary = client.get("/api/inventory/summary", headers=headers).json()
    assert summary["next_show"] == {"id": 1, "name": "TEST show", "show_date": "2026-12-20", "cards": 2}
    with session_scope(client.app.state.session_factory) as session:
        for day in (18, 19, 20):
            sabo_watches.run_checks(session, date(2026, 12, day))
        titles = [title for title in session.scalars(select(Notification.title)) if "Whatnot" in title]
    assert titles == ["Sabo: 1 Whatnot show is on in the next 1 day"]
