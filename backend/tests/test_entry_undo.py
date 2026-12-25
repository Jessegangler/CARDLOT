"""Undoing an entry from the bookkeeping screens takes its cards along (services/entry_undo.py)."""

from datetime import date

import pytest
from conftest import account_id, get_user, sign_in
from sqlalchemy import select, update

from cardlot.db import init_db
from cardlot.errors import BookkeepingError
from cardlot.models import Card, CardStatus, JournalEntry, JournalLine, Sale
from cardlot.services import (
    entry_undo,
    low_value_cards,
    periods,
    problems,
    purchases,
    reports,
    sales,
    sales_tax_returns,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.completed_sales import completed_sales

DAY = date(2026, 12, 15)
BANK_PAYMENT = purchases.Payment(PaymentMethod.BANK)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def buy(session, approver):
    def purchase(cost_cents=1000, count=1, post_now=True):
        return purchases.record_purchase(
            session,
            approver,
            entry_date=DAY,
            reference="TEST purchase",
            cards=[purchases.NewCard("TEST card", cost_cents, count)],
            cards_total_cents=cost_cents,
            payment=BANK_PAYMENT,
            post_now=post_now,
        )

    return purchase


@pytest.fixture
def send_to_grading(session, approver):
    def grading(card):
        return purchases.send_to_grader(
            session,
            approver,
            entry_date=DAY,
            reference="TEST grading",
            card_ids=[card.id],
            fee_per_card_cents=2500,
            shipping_and_insurance_cents=0,
            payment=BANK_PAYMENT,
            post_now=True,
        )

    return grading


@pytest.fixture
def sell(session, approver):
    def sale(card, post_now=True):
        sold = sales.record_direct_sale(
            session,
            approver,
            entry_date=DAY,
            reference="TEST sale",
            cards=[sales.SoldCard(card.id, 4000)],
            payment_method=PaymentMethod.ZELLE,
            buyer_state="MI",
            shipping_cents=500,
            post_now=post_now,
        )
        return session.get(JournalEntry, sold.entry_id)

    return sale


@pytest.fixture
def books_match_cards(session):
    """1290 equals the cost of the cards in stock, which only holds once nothing is left as a draft."""

    def check():
        in_books = reports.net_by_account(session, None, DAY).get(account_id(session, "1290"), 0)
        return in_books == low_value_cards.unsold_cost_cents(session)

    return check


def cards_left(session):
    session.expire_all()
    return session.query(Card).count()


def test_deleting_a_purchase_draft_takes_its_cards_out(session, approver, buy):
    entry_undo.delete_draft(session, approver, buy(post_now=False).entry)
    assert cards_left(session) == 0


def test_reversing_a_purchase_takes_its_cards_out(session, approver, buy, books_match_cards):
    entry_undo.reverse_entry(session, approver, buy().entry, DAY)
    assert cards_left(session) == 0 and books_match_cards()


def test_a_purchase_whose_card_was_sold_stays(session, approver, buy, sell):
    bought = buy(1000, 3)
    sell(bought.cards[0])
    with pytest.raises(BookkeepingError, match="CL-000001 was sold or changed"):
        entry_undo.reverse_entry(session, approver, bought.entry, DAY)


def test_reversing_a_sale_puts_the_card_back_and_undoes_its_tax(session, approver, buy, sell, books_match_cards):
    card = buy().cards[0]
    entry_undo.reverse_entry(session, approver, sell(card), DAY)
    assert (card.status, card.cost_cents) == (CardStatus.HOLD, 1000) and books_match_cards()
    quarter = sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4")
    assert (quarter.taxable_cents, quarter.shipping_left_out_cents, quarter.tax_collected_cents) == (0, 0, 0)
    sell(card)


def test_deleting_a_sale_draft_removes_the_sale(session, approver, buy, sell):
    group = buy(1000, 3).cards[0]
    entry_undo.delete_draft(session, approver, sell(group, post_now=False))
    assert (group.group_count, group.cost_cents) == (3, 1000)
    assert session.query(Sale).count() == 0


@pytest.mark.parametrize("posted", [True, False])
@pytest.mark.parametrize("gone", [0, 60])
def test_low_value_cards_that_left_the_pile_keep_their_purchase(session, approver, posted, gone):
    bought = low_value_cards.add_cards(
        session,
        approver,
        move_date=DAY,
        cards=100,
        cost_cents=1000,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=posted,
    )
    if gone:
        low_value_cards.give_away(session, approver, move_date=DAY, cards=gone, post_now=True)
    session.commit()

    def undo():
        if posted:
            entry_undo.reverse_entry(session, approver, bought.entry, DAY)
        else:
            entry_undo.delete_draft(session, approver, bought.entry)

    if gone:
        with pytest.raises(BookkeepingError, match="Undo those first"):
            undo()
        session.rollback()
    else:
        undo()
    assert low_value_cards.pool(session).cards == (100 - gone if gone else 0)


def test_a_refunded_sale_and_its_refund_stay(session, approver, buy, sell):
    entry = sell(buy().cards[0])
    sale = session.query(Sale).one()
    refund = problems.refund_sale(
        session,
        approver,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(sale.items[0].id, 1000)],
        post_now=True,
    )
    for each in (entry, refund):
        with pytest.raises(BookkeepingError, match="can't be undone here"), session.begin_nested():
            entry_undo.reverse_entry(session, approver, each, DAY)


def test_a_sale_is_not_reversed_before_it_happened(session, approver, buy):
    card = buy().cards[0]
    sale = sales.record_direct_sale(
        session,
        approver,
        entry_date=date(2027, 1, 5),
        reference="TEST direct",
        cards=[sales.SoldCard(card.id, 5000)],
        payment_method=PaymentMethod.PAYPAL,
        buyer_state="OH",
        post_now=True,
    )
    december = reports.net_profit_cents(session, None, date(2026, 12, 31))
    entry = session.get(JournalEntry, sale.entry_id)
    with pytest.raises(BookkeepingError, match="before that"):
        entry_undo.reverse_entry(session, approver, entry, date(2026, 12, 31))
    assert reports.net_profit_cents(session, None, date(2026, 12, 31)) == december
    entry_undo.reverse_entry(session, approver, entry, date(2027, 1, 5))
    assert card.status == CardStatus.HOLD


def test_a_profit_split_is_taken_back_on_its_own_date_so_a_year_is_never_split_twice(session, approver, books):
    split = periods.split_year_profit(session, approver, 2026)
    year_end = date(2026, 12, 31)
    shared = reports.net_by_account(session, None, year_end)[account_id(session, "3000")]
    with pytest.raises(BookkeepingError, match="on its own date"):
        entry_undo.reverse_entry(session, approver, split, date(2027, 1, 3))
    entry_undo.reverse_entry(session, approver, split, year_end)
    periods.split_year_profit(session, approver, 2026)
    assert reports.net_by_account(session, None, year_end)[account_id(session, "3000")] == shared


def test_reversing_a_trade_swaps_the_cards_back(session, approver, buy, books_match_cards):
    group = buy(1000, 10).cards[0]
    trade = purchases.record_trade(
        session,
        approver,
        entry_date=DAY,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(group.id, 500), purchases.TradedCard(group.id, 500)],
        cards_in=[purchases.NewCard("TEST in", 1000)],
        post_now=True,
    )
    assert [(sale.channel, sale.cost_cents) for sale in completed_sales(session, DAY, DAY)] == [("trade", 100)] * 2
    entry_undo.reverse_entry(session, approver, trade.entry, DAY)
    assert completed_sales(session, DAY, DAY) == []
    assert (group.group_count, group.cost_cents) == (10, 1000)
    assert cards_left(session) == 1 and books_match_cards()


def test_reversing_a_grading_keeps_the_card_whatever_its_line_says(
    session, approver, buy, send_to_grading, books_match_cards
):
    card = buy().cards[0]
    grading = send_to_grading(card)
    next(line for line in grading.lines if line.card_id).description = "TEST other words"
    session.flush()
    entry_undo.reverse_entry(session, approver, grading, DAY)
    assert (card.status, card.cost_cents) == (CardStatus.HOLD, 1000) and books_match_cards()


def test_entries_saved_before_the_grading_marker_can_still_be_undone(
    session, approver, buy, send_to_grading, books_match_cards
):
    kept, removed = buy().cards[0], buy()
    grading = send_to_grading(kept)
    session.execute(update(JournalLine).values(is_grading=None))
    session.commit()
    init_db(session.get_bind())  # what every start does
    session.expire_all()
    marked = session.scalars(select(JournalLine).where(JournalLine.is_grading)).all()
    assert [line.entry_id for line in marked] == [grading.id]
    assert not session.scalars(select(JournalLine).where(JournalLine.is_grading.is_(None))).all()
    entry_undo.reverse_entry(session, approver, grading, DAY)
    entry_undo.reverse_entry(session, approver, removed.entry, DAY)
    assert (kept.status, kept.cost_cents) == (CardStatus.HOLD, 1000)
    assert cards_left(session) == 1 and books_match_cards()


def test_a_bought_card_named_like_a_grading_line_is_not_marked_by_a_later_start(session, buy):
    buy().cards[0].description = "Grading: TEST"
    session.scalars(select(JournalLine).where(JournalLine.card_id.is_not(None))).one().description = "Grading: TEST"
    session.commit()
    init_db(session.get_bind())
    session.expire_all()
    assert not session.scalars(select(JournalLine).where(JournalLine.is_grading)).all()


def test_reversing_a_write_off_puts_the_card_back(session, approver, buy, books_match_cards):
    card = buy().cards[0]
    entry = problems.write_off_card(session, approver, card_id=card.id, reason="TEST", entry_date=DAY, post_now=True)
    entry_undo.reverse_entry(session, approver, entry, DAY)
    assert (card.status, card.cost_cents) == (CardStatus.HOLD, 1000) and books_match_cards()


def test_the_screens_delete_button_takes_the_cards_too(client):
    headers = sign_in(client, "test-approver")
    bought = client.post(
        "/api/bookkeeping/events/purchase",
        json={
            "entry_date": "2026-12-01",
            "reference": "TEST stock",
            "cards": [{"description": "TEST card", "price_cents": 1500}],
            "cards_total_cents": 1500,
            "payment": {"method": "bank"},
        },
        headers=headers,
    ).json()
    entry_id = bought["entry"]["id"]
    assert client.delete(f"/api/bookkeeping/entries/{entry_id}", headers=headers).status_code == 200
    assert client.get("/api/inventory/cards", headers=headers).json() == []


@pytest.mark.parametrize("posted", [True, False])
def test_a_sale_is_not_undone_while_the_fee_added_later_stays_in_the_books(session, approver, buy, posted):
    def undo(entry):
        if posted:
            entry_undo.reverse_entry(session, approver, entry, DAY)
        else:
            entry_undo.delete_draft(session, approver, entry)

    card = buy().cards[0]
    sale = sales.record_direct_sale(
        session,
        approver,
        entry_date=DAY,
        reference="TEST direct",
        cards=[sales.SoldCard(card.id, 5000)],
        payment_method=PaymentMethod.PAYPAL,
        buyer_state="OH",
        post_now=posted,
    )
    sale_entry = session.get(JournalEntry, sale.entry_id)
    fee_entry = sales.add_fee(session, approver, sale, 200, DAY, post_now=posted)
    session.commit()
    with pytest.raises(BookkeepingError, match="Undo that entry first"):
        undo(sale_entry)
    session.rollback()
    undo(fee_entry)
    undo(sale_entry)
    assert card.status == CardStatus.HOLD
