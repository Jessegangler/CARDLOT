"""eBay gives part of the price back and the buyer keeps the card: the sale says so, like the books (#720)."""

import csv
import io
import zipfile
from datetime import date

import pytest
from conftest import get_user
from sqlalchemy import select, text
from test_ebay_sale_kinds import payout_file, sale_row, stock

from cardlot import db
from cardlot.models import CardStatus, Sale, SaleItem
from cardlot.services import completed_sales, ebay_payouts, order_refunds, problems, year_end

DAY = date(2026, 12, 20)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def refund_row(item, net=None, **more):
    return {"Type": "Refund", "Item subtotal": item, "Net amount": net or item, **more}


def post(session, user, *rows, ref, paid='"Dec 15, 2026"'):
    rows = [{**row, "Payout date": paid} for row in rows]
    (payout,) = ebay_payouts.import_ebay_file(session, user, payout_file(*rows, ref=ref))
    session.flush()
    return payout


def refunded(session):
    return [item.refunded_cents for item in session.scalars(select(SaleItem).order_by(SaleItem.id))]


def package(session, year):
    files = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, year, None)))
    names = ("cost-of-goods-by-card.csv", "refunds-and-returns.csv")
    return [list(csv.reader(io.StringIO(files.read(name).decode())))[1:] for name in names]


@pytest.mark.parametrize("refund_first", [False, True])
def test_part_of_the_price_back_lowers_the_profit(session, approver, refund_first):
    card = stock(session, approver, 400)
    # $2.00 of the price and $0.50 of the shipping go back, and eBay returns $0.30 of its fee.
    more = {"Shipping and handling": "-0.50", "Final Value Fee - variable": "0.30"}
    files = [(sale_row(card.serial), "TEST-1"), (refund_row("-2.00", "-2.20", **more), "TEST-2")]
    for row, ref in reversed(files) if refund_first else files:
        post(session, approver, row, ref=ref)
    (sold,) = completed_sales.completed_sales(session, date(2026, 12, 1), date(2026, 12, 31))
    assert (sold.price_cents, sold.net_cents, sold.profit_cents) == (700, 650, 250)
    sales, given_back = package(session, 2026)
    assert sales[0][5:8] == ["sold", "9.00", "2.00"]
    assert [row[7] for row in given_back] == ["2.00"]


def test_a_refund_in_a_draft_waits_until_it_is_posted(session, approver):
    card = stock(session, approver, 400)
    post(session, approver, sale_row(card.serial), ref="TEST-1")
    partner = get_user(session, "test-partner")
    payout = post(session, partner, refund_row("-2.00"), ref="TEST-2")
    assert refunded(session) == [0]
    ebay_payouts.approve_payout(session, approver, payout)
    assert refunded(session) == [200]


def test_a_refund_on_a_lot_is_shared_until_returns_says_which_card(session, approver):
    group = stock(session, approver, 1000, count=10)
    post(session, approver, sale_row(group.serial, quantity=3), ref="TEST-1")
    post(session, approver, refund_row("-3.00"), ref="TEST-2")
    assert refunded(session) == [100, 100, 100]
    first = session.scalars(select(SaleItem).order_by(SaleItem.id)).first()
    problems.return_received(session, approver, sale_item_id=first.id, condition_ok=True, entry_date=DAY, post_now=True)
    assert refunded(session) == [300, 0, 0]
    post(session, approver, refund_row("-1.01"), ref="TEST-3")
    assert refunded(session) == [300, 50, 51]


def test_a_return_before_its_refund_counts_once(session, approver):
    card = stock(session, approver, 400)
    post(session, approver, sale_row(card.serial), ref="TEST-1")
    (item,) = session.scalars(select(SaleItem))
    problems.return_received(session, approver, sale_item_id=item.id, condition_ok=True, entry_date=DAY, post_now=True)
    post(session, approver, refund_row("-9.00"), ref="TEST-2", paid='"Jan 5, 2027"')
    assert refunded(session) == [900]
    # The card came back in December and the money went back in January, as in the books.
    sales, december = package(session, 2026)
    assert sales[0][5:8] == ["returned", "9.00", ""]
    assert [row[7:] for row in december] == [["", "", "4.00"]]
    assert [row[7:] for row in package(session, 2027)[1]] == [["9.00", "", ""]]


def test_a_january_refund_leaves_december_alone(session, approver):
    card = stock(session, approver, 400)
    post(session, approver, sale_row(card.serial), ref="TEST-1")
    december = package(session, 2026)
    post(session, approver, refund_row("-2.00"), ref="TEST-2", paid='"Jan 5, 2027"')
    assert package(session, 2026) == december
    assert [row[7] for row in package(session, 2027)[1]] == ["2.00"]


def test_refunds_from_before_reach_their_sales_once(session, approver):
    card = stock(session, approver, 400)
    post(session, approver, sale_row(card.serial), ref="TEST-1")
    post(session, approver, refund_row("-2.00"), ref="TEST-2")
    session.scalars(select(SaleItem)).one().refunded_cents = 0  # as an older CARDLOT left it
    session.commit()
    with session.get_bind().begin() as connection:
        connection.execute(text("ALTER TABLE sale_items DROP COLUMN refund_fees_cents"))
    for _ in range(2):
        db.init_db(session.get_bind())
        session.expire_all()
        assert refunded(session) == [200]
    order_refunds.put_on_sale(session, session.scalars(select(Sale)).one())
    assert refunded(session) == [200]


@pytest.mark.parametrize(
    ("total", "rooms", "shares"),
    [(2, [1, 1, 1], [0, 1, 1]), (500, [300, 100], [300, 100]), (-5, [10], [0]), (5, [0, 0], [0, 0])],
)
def test_no_card_gets_more_than_its_price(total, rooms, shares):
    assert order_refunds.split_up_to(total, rooms) == shares


@pytest.mark.parametrize("refund_paid", ["", '"Dec 17, 2026"', '"Jan 5, 2027"'])
def test_a_card_that_cost_nothing_can_come_back(session, approver, refund_paid):
    """A return books nothing then, so the log keeps its day: December's lists stay as they were."""
    card = stock(session, approver, 400)
    post(session, approver, sale_row(card.serial), ref="TEST-1")
    (item,) = session.scalars(select(SaleItem))
    item.cost_cents = 0  # as for a card that came free with others
    if refund_paid:
        post(session, approver, refund_row("-9.00"), ref="TEST-2", paid=refund_paid)
    december = package(session, 2026)
    day = date(2027, 1, 8)
    entry = problems.return_received(session, approver, sale_item_id=item.id, condition_ok=True, entry_date=day)
    assert entry is None and card.status == CardStatus.HOLD and refunded(session) == [900]
    assert package(session, 2026) == december
    assert "2027-01-08" in [row[0] for row in package(session, 2027)[1]]
