"""Low-value cards sold by count: with a logged card, outside an event, and brought back. Synthetic data only."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account, sign_in
from sqlalchemy import select

from cardlot import db
from cardlot.errors import BookkeepingError
from cardlot.models import (
    CardShow,
    CardShowSale,
    CardShowSaleLine,
    CardStatus,
    JournalEntry,
    LowValueMoveKind,
    Sale,
    SalePileItem,
)
from cardlot.services import (
    entry_undo,
    low_value_cards,
    pile_sales,
    problems,
    purchases,
    sale_lookup,
    sales,
    sales_tax_returns,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.low_value_cards import Pool

BOUGHT = date(2026, 12, 1)
SOLD = date(2026, 12, 10)
TODAY = date(2026, 12, 21)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def pile(session, approver):
    """100 cards for $10.00, bought and booked."""
    payment = purchases.Payment(PaymentMethod.BANK)
    return low_value_cards.add_cards(
        session, approver, move_date=BOUGHT, cards=100, cost_cents=1000, payment=payment, post_now=True
    )


@pytest.fixture
def star(session, approver):
    return purchases.record_purchase(
        session,
        approver,
        entry_date=BOUGHT,
        reference="TEST star",
        cards=[purchases.NewCard("TEST star", 300)],
        cards_total_cents=300,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    ).cards[0]


def sell(session, user, count=5, price_cents=1000, cards=(), description="TEST commons", **more):
    return pile_sales.record_direct_sale(
        session,
        user,
        entry_date=SOLD,
        reference="Direct sale to TEST buyer",
        cards=list(cards),
        from_pile=[pile_sales.PileCards(count, price_cents, description)],
        payment_method=PaymentMethod.PAYPAL,
        buyer_state="MI",
        post_now=True,
        **more,
    )


def refund(session, user, sale, *, cents=0, cards_back=0, **more):
    pile_refunds = [problems.PileRefund(sale.pile_items[0].id, cents, cards_back)] if cents or cards_back else []
    more = {"refunds": [], **more}
    return problems.refund_sale(
        session, user, sale_id=sale.id, entry_date=TODAY, pile_refunds=pile_refunds, post_now=True, **more
    )


def inventory_gap(session):
    return low_value_cards.compare_with_books(session, TODAY).difference_cents


def taxable(session):
    return sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4").taxable_cents


def test_refunding_a_card_leaves_the_tax_on_the_pile_cards_of_the_same_sale(session, approver, pile, star):
    entry = sales.record_show_sale(
        session,
        approver,
        show_date=SOLD,
        reference="TEST show",
        cards=[sales.SoldCard(star.id, 1000)],
        from_pile=[sales.SoldFromPile(10, "TEST commons", 1000, 100)],
        tax_state="MI",
        tax_cents=120,
        payment_method=PaymentMethod.SHOW_CASH,
    )
    sale = session.scalars(select(Sale).where(Sale.entry_id == entry.id)).one()
    assert taxable(session) == 2000
    refunded = refund(session, approver, sale, refunds=[problems.ItemRefund(sale.items[0].id, 1000)])
    assert lines_by_account(refunded) == {"4000": 1000, "2230": 60, "1280": -1060}
    assert taxable(session) == 1000


def test_five_cards_in_a_dm_and_two_come_back(session, approver, pile):
    sale = sell(session, approver, shipping_cents=100)
    assert lines_by_account(session.get(JournalEntry, sale.entry_id)) == {
        "PayPal": 1160,
        "4000": -1000,
        "4110": -100,
        "2230": -60,
        "5000": 50,
        "1290": -50,
    }
    assert low_value_cards.pool(session) == Pool(95, 950)
    back = refund(session, approver, sale, cents=400, cards_back=2)
    assert lines_by_account(back) == {"4000": 400, "2230": 24, "PayPal": -424, "1290": 20, "5000": -20}
    assert low_value_cards.pool(session) == Pool(97, 970)
    assert (taxable(session), inventory_gap(session)) == (600, 0)


def test_money_and_cards_can_come_at_different_times_and_never_too_much(session, approver, pile):
    sale = sell(session, approver, count=3, price_cents=900)
    refund(session, approver, sale, cents=900)
    assert low_value_cards.pool(session) == Pool(97, 970)
    refund(session, approver, sale, cards_back=1)
    refund(session, approver, sale, cards_back=2)
    assert (low_value_cards.pool(session), inventory_gap(session)) == (Pool(100, 1000), 0)
    for more in ({"cents": 1}, {"cards_back": 1}):
        with pytest.raises(BookkeepingError):
            refund(session, approver, sale, **more)
    with pytest.raises(BookkeepingError, match="nothing left"):
        problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=TODAY)


def test_cards_back_bring_exactly_their_cost_whatever_the_rounding(session, approver, pile):
    low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=1, cost_cents=1, payment=None)
    sale = sell(session, approver, count=7)
    cost = sale.pile_items[0].cost_cents
    for _ in range(7):
        refund(session, approver, sale, cards_back=1)
    returned = [move.cost_cents for move in low_value_cards.moves(session) if move.kind == LowValueMoveKind.RETURNED]
    assert (sum(returned), low_value_cards.pool(session)) == (cost, Pool(101, 1001))


def test_cancelling_a_mixed_sale_puts_everything_back(session, approver, pile, star):
    sale = sell(session, approver, cards=[sales.SoldCard(star.id, 2000)], shipping_cents=100)
    entry = problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=TODAY, post_now=True)
    assert lines_by_account(entry)["PayPal"] == -3280
    assert (low_value_cards.pool(session), star.status) == (Pool(100, 1000), CardStatus.HOLD)
    assert (inventory_gap(session), taxable(session)) == (0, 0)


def test_undoing_the_entry_puts_the_cards_back_unless_something_was_refunded(session, approver, pile):
    first, second = sell(session, approver), sell(session, approver)
    entry_undo.reverse_entry(session, approver, session.get(JournalEntry, first.entry_id), TODAY)
    assert (low_value_cards.pool(session), inventory_gap(session), taxable(session)) == (Pool(95, 950), 0, 1000)
    refund(session, approver, second, cents=100)
    with pytest.raises(BookkeepingError, match="refund"):
        entry_undo.reverse_entry(session, approver, session.get(JournalEntry, second.entry_id), TODAY)


@pytest.mark.parametrize(("count", "price_cents"), [(101, 1000), (0, 1000), (5, 0)])
def test_only_what_the_pile_holds_can_be_sold(session, approver, pile, count, price_cents):
    with pytest.raises(BookkeepingError):
        sell(session, approver, count=count, price_cents=price_cents)


@pytest.mark.parametrize("search", ["commons", "2026-12-10", "$10", "10.60", "TEST buyer 12/10/2026"])
def test_a_sale_of_only_pile_cards_is_found(session, approver, pile, search):
    sale = sell(session, approver)
    assert sale_lookup.find_sales(session, search, limit=10) == [sale]
    assert sale_lookup.find_sales(session, "2026-12-11", limit=10) == []


def test_sell_and_refund_through_the_api(client):
    headers = sign_in(client, "test-approver")
    pile = {"move_date": "2026-12-01", "cards": 100, "cost_cents": 1000, "payment": {"method": "bank"}}
    client.post("/api/inventory/low-value/add", json={**pile, "post_now": True}, headers=headers)
    body = {
        "entry_date": "2026-12-10",
        "reference": "Direct sale to TEST buyer",
        "cards": [],
        "from_pile": [{"count": 5, "price_cents": 1000}],
        "payment_method": "venmo",
        "buyer_state": "OH",
        "post_now": True,
    }
    sold = client.post("/api/bookkeeping/events/direct-sale", json=body, headers=headers)
    assert sold.status_code == 200, sold.text
    (record,) = client.get("/api/bookkeeping/sale-records", headers=headers).json()
    (item,) = record["pile_items"]
    assert (item["description"], item["count"], item["price_cents"], item["returned"]) == (
        "Low-value cards",
        5,
        1000,
        0,
    )
    refunded = client.post(
        f"/api/bookkeeping/events/sales/{record['id']}/refund",
        json={
            "entry_date": "2026-12-11",
            "refunds": [],
            "pile_refunds": [{"pile_item_id": item["id"], "amount_cents": 1000, "cards_back": 5}],
            "post_now": True,
        },
        headers=headers,
    )
    assert refunded.status_code == 200, refunded.text
    assert client.get("/api/inventory/low-value", headers=headers).json()["cards"] == 100


def test_event_sales_from_before_get_their_pile_cards(session, approver, pile):
    sale = sell(session, approver)
    show = CardShow(client_id="TEST-1", name="TEST show", show_date=SOLD, start_cash_cents=0)
    line = CardShowSaleLine(description="TEST commons", count=5, price_cents=1000)
    show.sales.append(CardShowSale(client_id="TEST-2", payment_method="paypal", entry_id=sale.entry_id, lines=[line]))
    session.add(show)
    sale.pile_items.clear()
    session.commit()
    db._fill_pile_items(session.get_bind())
    item = session.scalars(select(SalePileItem)).one()
    assert (item.sale_id, item.count, item.price_cents, item.cost_cents, item.returned) == (sale.id, 5, 1000, 50, 0)
