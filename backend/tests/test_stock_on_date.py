"""Closing a month later (#371): what happened since must not change what was in stock then. Synthetic data only."""

from datetime import date

import pytest
from conftest import get_user

from cardlot.models import ShowResult
from cardlot.services import entry_undo, low_value_cards, opening, periods, problems, purchases, sales, whatnot
from cardlot.services.accounts import PaymentMethod
from cardlot.services.stock_on_date import stock_on
from cardlot.services.whatnot import CardResult, PickedCard

BOUGHT = date(2026, 12, 1)
SOLD_IN_DECEMBER = date(2026, 12, 10)
MONTH_END = date(2026, 12, 31)
JANUARY = date(2027, 1, 2)
BANK = purchases.Payment(PaymentMethod.BANK)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def buy(session, user, day=BOUGHT, cost_cents=1500, count=1):
    return purchases.record_purchase(
        session,
        user,
        entry_date=day,
        reference="TEST stock",
        cards=[purchases.NewCard("TEST card", cost_cents, group_count=count)],
        cards_total_cents=cost_cents,
        payment=BANK,
        post_now=True,
    )


def sell(session, user, card, day):
    return sales.record_direct_sale(
        session,
        user,
        entry_date=day,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 4000)],
        payment_method=PaymentMethod.ZELLE,
        buyer_state="OH",
        post_now=True,
    )


def matches(session, month):
    checks = {check.key: check for check in periods.close_checks(session, month)}
    return checks["inventory_matches"].ok


def test_a_card_sold_in_january_was_in_stock_at_the_end_of_december(session, approver):
    card = buy(session, approver).cards[0]
    sell(session, approver, card, JANUARY)

    assert stock_on(session, MONTH_END).cost_cents == 1500 and matches(session, "2026-12")
    assert stock_on(session, JANUARY).cost_cents == 0 and matches(session, "2027-01")


def test_nothing_that_happens_in_january_changes_december(session, approver):
    group = buy(session, approver, count=3).cards[0]
    written_off, graded, streamed = (buy(session, approver).cards[0] for _ in range(3))
    bought_by_mistake = buy(session, approver, cost_cents=700)
    returned = sell(session, approver, buy(session, approver).cards[0], SOLD_IN_DECEMBER)
    low_value_cards.add_cards(
        session, approver, move_date=BOUGHT, cards=100, cost_cents=1000, payment=BANK, post_now=True
    )
    given = low_value_cards.give_away(session, approver, move_date=SOLD_IN_DECEMBER, cards=10, post_now=True)
    december = stock_on(session, MONTH_END)
    assert december.cost_cents == 4 * 1500 + 700 + 900 and matches(session, "2026-12")

    sell(session, approver, group, JANUARY)
    problems.write_off_card(session, approver, card_id=written_off.id, reason="TEST", entry_date=JANUARY, post_now=True)
    purchases.send_to_grader(
        session,
        approver,
        entry_date=JANUARY,
        reference="TEST grading",
        card_ids=[graded.id],
        fee_per_card_cents=2000,
        shipping_and_insurance_cents=0,
        payment=BANK,
        post_now=True,
    )
    entry_undo.reverse_entry(session, approver, bought_by_mistake.entry, JANUARY)
    item = returned.items[0]
    refund = problems.ItemRefund(item.id, item.price_cents)
    problems.refund_sale(session, approver, sale_id=returned.id, entry_date=JANUARY, refunds=[refund], post_now=True)
    problems.return_received(
        session, approver, sale_item_id=item.id, condition_ok=True, entry_date=JANUARY, post_now=True
    )
    low_value_cards.undo(session, approver, given.id, JANUARY)
    low_value_cards.make_binder(session, approver, move_date=JANUARY, cards=50, description="TEST binder")
    buy(session, approver, day=JANUARY)
    session.flush()

    later = stock_on(session, MONTH_END)
    assert later.cost_cents == december.cost_cents and later.pile == december.pile
    assert sorted(card.cost_cents for card in later.cards) == sorted(card.cost_cents for card in december.cards)
    assert matches(session, "2026-12") and matches(session, "2027-01")

    # Sold in a stream: the card is gone at once, and its cost leaves the books with the payout.
    show = whatnot.create_show(session, approver, "TEST stream", JANUARY, [PickedCard(streamed.id, 1000)])
    whatnot.record_results(session, approver, show, [CardResult(streamed.id, ShowResult.SOLD, 1500)])
    assert matches(session, "2026-12")


@pytest.mark.parametrize("opened", [1, 2, 3])
def test_opened_boxes_were_not_in_stock_before_they_were_bought(session, approver, opened):
    """The purchase names only the box, at its full cost, also once that cost is on the cards that came out."""
    before_it = date(2026, 11, 30)
    box = purchases.record_purchase(
        session,
        approver,
        entry_date=BOUGHT,
        reference="TEST boxes",
        cards=[purchases.NewCard("TEST hobby box", 10001, group_count=3, details={"kind": "sealed_box"})],
        cards_total_cents=10001,
        payment=BANK,
        post_now=True,
    ).cards[0]
    came = []
    for _ in range(opened):
        cost_cents = box.cost_cents // box.group_count
        pulls = [purchases.NewCard("TEST pull", cost_cents - 1000), purchases.NewCard("TEST pull", 1000)]
        came += opening.open_one(session, approver, box.id, pulls, SOLD_IN_DECEMBER).cards

    def all_right():
        session.flush()
        assert stock_on(session, before_it).cards == []
        assert stock_on(session, SOLD_IN_DECEMBER).cost_cents == stock_on(session, MONTH_END).cost_cents == 10001
        assert all(matches(session, month) for month in ("2026-11", "2026-12", "2027-01"))

    all_right()
    # What happens to the cards later doesn't matter either: one is sold and comes back, the other goes to a grader.
    item = sell(session, approver, came[0], JANUARY).items[0]
    all_right()
    refund = problems.ItemRefund(item.id, item.price_cents)
    problems.refund_sale(session, approver, sale_id=item.sale_id, entry_date=JANUARY, refunds=[refund], post_now=True)
    problems.return_received(
        session, approver, sale_item_id=item.id, condition_ok=True, entry_date=JANUARY, post_now=True
    )
    purchases.send_to_grader(
        session,
        approver,
        entry_date=JANUARY,
        reference="TEST grading",
        card_ids=[came[1].id],
        fee_per_card_cents=2000,
        shipping_and_insurance_cents=0,
        payment=BANK,
        post_now=True,
    )
    all_right()


def test_a_box_that_came_out_of_a_case_was_not_in_stock_before_the_case(session, approver):
    case = purchases.record_purchase(
        session,
        approver,
        entry_date=BOUGHT,
        reference="TEST case",
        cards=[purchases.NewCard("TEST case", 9000, details={"kind": "sealed_box"})],
        cards_total_cents=9000,
        payment=BANK,
        post_now=True,
    ).cards[0]
    boxes = [purchases.NewCard("TEST box", 9000, group_count=2, details={"kind": "sealed_box"})]
    box = opening.open_one(session, approver, case.id, boxes, SOLD_IN_DECEMBER).cards[0]
    opening.open_one(session, approver, box.id, [purchases.NewCard("TEST pull", 4500)], SOLD_IN_DECEMBER)
    assert stock_on(session, date(2026, 11, 30)).cards == []
    assert stock_on(session, MONTH_END).cost_cents == 9000 and matches(session, "2026-11")
