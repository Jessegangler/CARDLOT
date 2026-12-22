"""Counting the low-value pile, writing cards off, giving logged cards away, and what bulk sells for. Synthetic data."""

from datetime import date, timedelta

import pytest
from conftest import get_user, lines_by_account, sign_in

from cardlot.errors import BookkeepingError
from cardlot.models import CardStatus, LowValueMoveKind
from cardlot.services import (
    entry_undo,
    low_value_cards,
    pile_prices,
    pile_sales,
    problems,
    purchases,
    sales,
    year_end,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.low_value_cards import Pool

BOUGHT = date(2026, 12, 1)
TODAY = date(2026, 12, 21)
BASE = "/api/inventory/low-value"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def pile(session, approver):
    """9,500 cards for $950.00, bought and booked."""
    payment = purchases.Payment(PaymentMethod.BANK)
    return low_value_cards.add_cards(
        session, approver, move_date=BOUGHT, cards=9_500, cost_cents=95_000, payment=payment, post_now=True
    )


def count(session, user, counted, are_gone, day=TODAY):
    return low_value_cards.recount(session, user, count_date=day, counted=counted, are_gone=are_gone, post_now=True)


def inventory_gap(session):
    return low_value_cards.compare_with_books(session, TODAY).difference_cents


def buy(session, user, *costs, group_count=1):
    return purchases.record_purchase(
        session,
        user,
        entry_date=BOUGHT,
        reference="TEST stock",
        cards=[purchases.NewCard("TEST card", cost, group_count) for cost in costs],
        cards_total_cents=sum(costs),
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    ).cards


def write_off(session, user, cards, **more):
    return problems.write_off_cards(
        session,
        user,
        card_ids=[card.id for card in cards],
        reason="TEST reason",
        entry_date=TODAY,
        post_now=True,
        **more,
    )


def test_missing_cards_that_are_gone_are_written_off(session, approver, pile):
    move = count(session, approver, 9_000, are_gone=True)
    assert lines_by_account(move.entry) == {"5000": 5_000, "1290": -5_000}
    assert (move.kind, move.note) == (LowValueMoveKind.LOST, "Counted 9,000, expected 9,500")
    assert (low_value_cards.pool(session), inventory_gap(session)) == (Pool(9_000, 90_000), 0)
    low_value_cards.undo(session, approver, move.id, TODAY)
    assert (low_value_cards.pool(session), inventory_gap(session)) == (Pool(9_500, 95_000), 0)


@pytest.mark.parametrize("counted", [9_000, 9_900])
def test_a_wrong_guess_changes_only_the_count(session, approver, pile, counted):
    move = count(session, approver, counted, are_gone=False)
    assert move.entry is None
    assert (low_value_cards.pool(session), inventory_gap(session)) == (Pool(counted, 95_000), 0)
    low_value_cards.undo(session, approver, move.id, TODAY)
    assert low_value_cards.pool(session) == Pool(9_500, 95_000)


def test_an_empty_pile_has_no_cost(session, approver, pile):
    with pytest.raises(BookkeepingError, match="empty pile"):
        count(session, approver, 0, are_gone=False)
    count(session, approver, 0, are_gone=True)
    assert (low_value_cards.pool(session), inventory_gap(session)) == (Pool(0, 0), 0)


@pytest.mark.parametrize(("counted", "are_gone"), [(9_500, False), (9_600, True), (-1, True)])
def test_a_count_that_makes_no_sense_is_refused(session, approver, pile, counted, are_gone):
    with pytest.raises(BookkeepingError):
        count(session, approver, counted, are_gone)


def test_a_count_is_compared_with_that_day(session, approver, pile):
    low_value_cards.give_away(session, approver, move_date=TODAY, cards=100, post_now=True)
    count(session, approver, 9_400, are_gone=False, day=TODAY - timedelta(days=1))
    assert low_value_cards.pool(session).cards == 9_300


def test_throwing_cards_away_needs_a_reason(session, approver, pile):
    with pytest.raises(BookkeepingError, match="what happened"):
        low_value_cards.write_off(session, approver, move_date=TODAY, cards=10, note=" ")
    move = low_value_cards.write_off(session, approver, move_date=TODAY, cards=10, note="TEST flood", post_now=True)
    assert lines_by_account(move.entry) == {"5000": 100, "1290": -100}


def test_several_cards_are_written_off_in_one_entry_and_undone_together(session, approver):
    cards = buy(session, approver, 500, 700)
    (group,) = buy(session, approver, 900, group_count=3)
    (sold,) = buy(session, approver, 100)
    sold.status = CardStatus.SOLD
    cards[1].status = CardStatus.LISTED
    done = write_off(session, approver, [*cards, group, sold])
    assert lines_by_account(done.entry) == {"5000": 2_100, "1290": -2_100}
    assert (done.left_out, done.listed) == ([sold], [cards[1]])
    assert {card.status for card in [*cards, group]} == {CardStatus.LOST}
    entry_undo.reverse_entry(session, approver, done.entry, TODAY)
    assert [(card.status, card.cost_cents, card.group_count) for card in [*cards, group]] == [
        (CardStatus.HOLD, 500, 1),
        (CardStatus.HOLD, 700, 1),
        (CardStatus.HOLD, 900, 3),
    ]


def test_given_away_cards_go_to_advertising_and_to_the_accountant(session, approver, pile):
    cards = buy(session, approver, 500, 700)
    done = write_off(session, approver, cards, given_away=True)
    assert lines_by_account(done.entry) == {"6000": 1_200, "1290": -1_200}
    assert cards[0].status == CardStatus.GIVEN_AWAY
    low_value_cards.give_away(session, approver, move_date=TODAY, cards=10, post_now=True)
    assert year_end.tax_summary(session, 2026).giveaways == Pool(12, 1_300)
    with pytest.raises(BookkeepingError, match="None of these"):
        write_off(session, approver, cards)
    entry_undo.reverse_entry(session, approver, done.entry, TODAY)
    assert (cards[0].status, inventory_gap(session)) == (CardStatus.HOLD, 0)
    assert year_end.tax_summary(session, 2026).giveaways == Pool(10, 100)


def test_what_low_value_cards_sell_for_each_month(session, approver, pile):
    binder = low_value_cards.make_binder(session, approver, move_date=BOUGHT, cards=90, description="TEST binder")

    def sell(day, cards, from_pile):
        return pile_sales.record_direct_sale(
            session,
            approver,
            entry_date=day,
            reference="TEST sale",
            cards=cards,
            from_pile=from_pile,
            payment_method=PaymentMethod.VENMO,
            buyer_state="OH",
        )

    sell(date(2026, 11, 30), [], [pile_sales.PileCards(10, 500)])
    sale = sell(TODAY, [sales.SoldCard(binder.card_id, 900)], [pile_sales.PileCards(20, 400)])
    refund = problems.PileRefund(sale.pile_items[0].id, 200, 10)
    problems.refund_sale(session, approver, sale_id=sale.id, entry_date=TODAY, refunds=[], pile_refunds=[refund])
    months = pile_prices.sold_by_month(session)
    assert months == [pile_prices.MonthSold("2026-11", 10, 500), pile_prices.MonthSold("2026-12", 100, 1_100)]
    assert pile_prices.worth_cents(months, 220) == 3_200
    assert pile_prices.worth_cents([], 220) is None


def test_a_pile_and_a_binder_that_do_not_move_are_flagged(session, approver, pile):
    long_ago = TODAY - timedelta(days=pile_prices.SLOW_DAYS)
    assert pile_prices.idle_since(session, TODAY) is None
    pile.move_date = long_ago
    assert pile_prices.idle_since(session, TODAY) == long_ago
    count(session, approver, 9_000, are_gone=False)
    assert pile_prices.idle_since(session, TODAY) == long_ago
    binder = low_value_cards.make_binder(session, approver, move_date=TODAY, cards=90, description="TEST binder")
    assert (pile_prices.idle_since(session, TODAY), pile_prices.old_binders(session, TODAY)) == (None, [])
    binder.move_date = long_ago
    assert pile_prices.old_binders(session, TODAY) == [binder.card]


def test_counting_and_giving_away_through_the_api(client):
    headers = sign_in(client, "test-approver")
    pile = {"move_date": "2026-12-01", "cards": 100, "cost_cents": 1000, "payment": {"method": "bank"}}
    client.post(f"{BASE}/add", json={**pile, "post_now": True}, headers=headers)
    assert client.get(f"{BASE}/count?on=2026-12-02", headers=headers).json() == {"cards": 100, "cost_cents": 1000}
    counted = {"count_date": "2026-12-02", "counted": 90, "are_gone": True, "post_now": True}
    assert client.post(f"{BASE}/count", json=counted, headers=headers).json()["cost_cents"] == -100
    lost = {"move_date": "2026-12-03", "cards": 10, "note": "TEST flood", "post_now": True}
    assert client.post(f"{BASE}/lost", json=lost, headers=headers).status_code == 201
    binder = {"move_date": "2026-12-03", "cards": 10, "description": "TEST binder"}
    client.post(f"{BASE}/binders", json=binder, headers=headers)
    (card,) = client.get("/api/inventory/cards", headers=headers).json()
    done = client.post(
        "/api/bookkeeping/events/write-off/several",
        json={"card_ids": [card["id"]], "reason": "TEST raffle", "entry_date": "2026-12-04", "given_away": True},
        headers=headers,
    ).json()
    assert (done["cards"], done["cost_cents"], done["left_out"]) == ([card["serial"]], 100, [])
    figures = client.get(BASE, headers=headers).json()
    assert (figures["cards"], figures["books"]["difference_cents"], figures["sold"]) == (70, 100, [])
