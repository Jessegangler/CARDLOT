"""The inventory dashboard's figures: GET /api/inventory/summary."""

from datetime import date, timedelta

from conftest import get_user, sign_in

from cardlot.models import (
    Card,
    CardStatus,
    Channel,
    Consignment,
    ConsignmentDirection,
    Contact,
    Sale,
    SaleItem,
    SaleItemOutcome,
)
from cardlot.services import problems, sales
from cardlot.services.accounts import PaymentMethod
from cardlot.services.inventory_summary import (
    AgeGroup,
    Attention,
    ListedBetween,
    LotReturn,
    SoldFigures,
    SportStock,
    inventory_summary,
    listed_between,
)

TODAY = date(2026, 12, 21)


def add_card(session, number, cost_cents, **fields):
    card = Card(serial=f"CL-{number:06d}", description=f"TEST card {number}", cost_cents=cost_cents, **fields)
    session.add(card)
    session.flush()
    return card


def sell(session, card, price_cents, sale_date=TODAY):
    return sales.record_direct_sale(
        session,
        get_user(session, "test-approver"),
        entry_date=sale_date,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, price_cents)],
        payment_method=PaymentMethod.PAYPAL,
        buyer_state="OH",
    )


def days_ago(days):
    return TODAY - timedelta(days=days)


def test_an_empty_inventory_has_no_made_up_figures(session):
    summary = inventory_summary(session, TODAY)
    assert (summary.cards_in_stock, summary.cost_in_stock_cents, summary.listed_value_cents) == (0, 0, 0)
    assert summary.sold_this_month == SoldFigures(0, 0, 0)
    assert summary.sell_through_percent is None and summary.average_days_to_sell is None
    assert summary.stock_by_sport == summary.recently_added == summary.lot_returns == []


def test_stock_counts_groups_as_cards_and_leaves_out_sold_and_lost(session):
    add_card(session, 1, 1000, sport="Hockey", purchase_date=days_ago(30), group_count=10)
    add_card(session, 2, 500, sport="Hockey", purchase_date=days_ago(31), assigned_to="TEST partner")
    listed = {"status": CardStatus.LISTED, "sport": "Baseball"}
    add_card(session, 3, 2000, purchase_date=days_ago(91), listed_price_cents=4000, listed_date=days_ago(31), **listed)
    add_card(session, 4, 100, listed_date=days_ago(30), **listed)
    add_card(session, 5, 300, status=CardStatus.AT_GRADER, purchase_date=days_ago(61))
    add_card(session, 6, 9900, status=CardStatus.LOST)
    add_card(session, 7, 9900, status=CardStatus.SOLD, sold_channel=Channel.WHATNOT)

    summary = inventory_summary(session, TODAY)
    assert (summary.cards_in_stock, summary.cost_in_stock_cents) == (14, 3900)
    assert (summary.cards_listed, summary.listed_value_cents, summary.listed_without_price) == (2, 4000, 1)
    assert summary.attention == Attention(listed_too_long=1, hold_unassigned=10, at_grader=1, whatnot_awaiting_payout=1)
    assert summary.stock_by_age == [
        AgeGroup("0-30 d", 10),
        AgeGroup("31-60 d", 1),
        AgeGroup("61-90 d", 1),
        AgeGroup("90+ d", 1),
        AgeGroup("No date", 1),
    ]
    assert summary.stock_by_sport == [
        SportStock("Baseball", 2100),
        SportStock("Hockey", 1500),
        SportStock("", 300),
    ]
    assert [card.serial for card in summary.recently_added] == ["CL-000007", "CL-000006", "CL-000005", "CL-000004"]


def test_sold_figures_use_the_net_after_fees_and_skip_cancelled_sales(session):
    bought = {"purchase_date": days_ago(40)}
    sell(session, add_card(session, 1, 1000, **bought), 1500)
    sell(session, add_card(session, 2, 200, **bought), 900, sale_date=days_ago(30))
    cancelled = sell(session, add_card(session, 3, 700, **bought), 5000)
    approver = get_user(session, "test-approver")
    problems.cancel_sale(session, approver, sale_id=cancelled.id, entry_date=TODAY)
    ebay_card = add_card(session, 4, 400, status=CardStatus.SOLD, sold_channel=Channel.EBAY)
    ebay_sale = Sale(channel=Channel.EBAY, sale_date=TODAY)
    ebay_sale.items = [SaleItem(card_id=ebay_card.id, price_cents=1000, cost_cents=400, net_after_fees_cents=750)]
    session.add(ebay_sale)
    session.flush()

    summary = inventory_summary(session, TODAY)
    assert summary.sold_this_month == SoldFigures(cards=2, sales_cents=2500, profit_cents=500 + 350)
    assert summary.sell_through_percent == 75  # 3 sold in 90 days, 1 (the cancelled one) back in stock
    assert summary.average_days_to_sell == 25  # 40 and 10 days; the eBay card has no purchase date


def test_a_full_refund_is_not_a_sale(session):
    sale = sell(session, add_card(session, 1, 1000), 1500)
    refund = [problems.ItemRefund(sale.items[0].id, 1500)]
    approver = get_user(session, "test-approver")
    problems.refund_sale(session, approver, sale_id=sale.id, entry_date=TODAY, refunds=refund)
    assert inventory_summary(session, TODAY).sold_this_month == SoldFigures(0, 0, 0)


def test_lot_returns_count_each_cost_once_and_skip_lots_with_unknown_sales(session):
    group = add_card(session, 1, 1000, group_count=2, lot="TEST good")
    sell(session, group, 2000)
    half_back = add_card(session, 2, 1000, lot="TEST poor")
    add_card(session, 3, 1000, lot="TEST poor", status=CardStatus.LOST)
    sell(session, half_back, 1000)
    sell(session, add_card(session, 4, 100, lot="TEST before go-live"), 900)
    add_card(session, 5, 100, lot="TEST before go-live", status=CardStatus.SOLD)
    add_card(session, 6, 100, lot="TEST nothing sold")
    lost_in_mail = add_card(session, 7, 500, lot="TEST lost", status=CardStatus.LOST)
    lost_sale = Sale(channel=Channel.DIRECT, sale_date=TODAY)
    lost_sale.items = [
        SaleItem(
            card_id=lost_in_mail.id,
            price_cents=800,
            cost_cents=500,
            refunded_cents=800,
            outcome=SaleItemOutcome.LOST_OR_REFUNDED,
        )
    ]
    session.add(lost_sale)
    session.flush()

    assert inventory_summary(session, TODAY).lot_returns == [
        LotReturn("TEST good", 100),
        LotReturn("TEST poor", -50),
        LotReturn("TEST lost", -100),
    ]


def test_the_endpoint_needs_a_sign_in_and_follows_a_purchase(client):
    assert client.get("/api/inventory/summary").status_code == 401
    headers = sign_in(client, "test-accountant")
    assert client.get("/api/inventory/summary", headers=headers).json()["cards_in_stock"] == 0
    purchase = {
        "entry_date": date.today().isoformat(),
        "reference": "TEST stock",
        "cards": [{"description": "TEST commons", "price_cents": 2000, "group_count": 50}],
        "cards_total_cents": 2000,
        "payment": {"method": "bank"},
    }
    approver = sign_in(client, "test-approver")
    assert client.post("/api/bookkeeping/events/purchase", json=purchase, headers=approver).status_code == 200
    summary = client.get("/api/inventory/summary", headers=headers).json()
    assert (summary["cards_in_stock"], summary["cost_in_stock_cents"]) == (50, 2000)
    assert summary["stock_by_age"][0] == {"label": "0-30 d", "cards": 50}


def test_cards_put_up_in_some_dates_and_how_many_of_them_sold(session):
    listed = {"status": CardStatus.LISTED}
    add_card(session, 1, 100, listed_date=days_ago(7), group_count=3, **listed)
    add_card(session, 2, 100, listed_date=days_ago(8), **listed)  # the day before
    add_card(session, 3, 100, **listed)  # no date
    owner = Contact(name="TEST owner")
    deal = Consignment(direction=ConsignmentDirection.IN, contact=owner, start_date=TODAY, fee_basis_points=2000)
    session.add(deal)
    add_card(session, 4, 0, listed_date=days_ago(2), consignment=deal, **listed)  # someone else's
    sold = add_card(session, 5, 100, listed_date=days_ago(3), listed_price_cents=900, **listed)
    sell(session, sold, 900)
    assert listed_between(session, days_ago(7), TODAY) == ListedBetween(listed=4, sold=1)
    assert listed_between(session, TODAY, TODAY) == ListedBetween(listed=0, sold=0)
