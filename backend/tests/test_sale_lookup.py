"""Finding sales, the cards that wait to come back, and returns on eBay sales (flowchart B5)."""

import pytest
from conftest import get_user, lines_by_account, sign_in
from test_ebay_payouts import CASE_1, payout_file, stock_card
from test_sales_and_problems import DAY, direct_sale, stock

from cardlot.errors import PermissionDenied
from cardlot.models import CardStatus, SaleItemOutcome
from cardlot.services import ebay_payouts, lots, problems, sale_lookup


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def refund(session, user, sale, cents, card_coming_back=True):
    return problems.refund_sale(
        session,
        user,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(sale.items[0].id, cents)],
        card_coming_back=card_coming_back,
    )


def ebay_refund_file(item_cents):
    amount = f"-{item_cents / 100:.2f}"
    return payout_file(
        amount,
        f'"Dec 20, 2026","Refund","TEST-ORDER-1","{amount}","Dec 21, 2026","TEST-PAYOUT-2","--","--","--","--",'
        f'"{amount}","--","--","--","{amount}","--"',
    )


def ebay_sale(session, user):
    """The $50.00 card of B10 F case 1, sold on eBay."""
    card = stock_card(session, user)
    ebay_payouts.import_ebay_file(session, user, CASE_1, "TEST.csv")
    (sale,) = sale_lookup.find_sales(session, card.serial, limit=10)
    return card, sale


def test_finds_a_sale_by_words_from_the_card_and_the_sale(session, approver):
    sale = direct_sale(session, approver, stock(session, approver))
    serial = sale.items[0].card.serial
    assert sale_lookup.find_sales(session, f"{serial.lower()} direct", limit=10) == [sale]
    assert sale_lookup.find_sales(session, f"{serial} nobody", limit=10) == []


def test_a_card_waits_from_the_full_refund_until_its_return(session, approver):
    sale = direct_sale(session, approver, stock(session, approver))
    refund(session, approver, sale, 1000)
    assert sale_lookup.sales_waiting_for_card(session) == []
    refund(session, approver, sale, 3000)
    assert sale_lookup.sales_waiting_for_card(session) == [sale]
    problems.return_received(session, approver, sale_item_id=sale.items[0].id, condition_ok=True, entry_date=DAY)
    assert sale_lookup.sales_waiting_for_card(session) == []


def test_an_ebay_order_refunded_in_full_waits_and_comes_back(session, approver):
    card, sale = ebay_sale(session, approver)
    assert sale_lookup.sales_waiting_for_card(session) == []
    ebay_payouts.import_ebay_file(session, approver, ebay_refund_file(5000), "TEST2.csv")
    assert sale_lookup.sales_waiting_for_card(session) == [sale]
    entry = problems.return_received(
        session, approver, sale_item_id=sale.items[0].id, condition_ok=True, entry_date=DAY
    )
    assert lines_by_account(entry) == {"1290": 5000, "5000": -5000}
    assert card.status == CardStatus.HOLD
    assert sale_lookup.sales_waiting_for_card(session) == []


def test_a_part_refund_on_ebay_does_not_wait(session, approver):
    ebay_sale(session, approver)
    ebay_payouts.import_ebay_file(session, approver, ebay_refund_file(1000), "TEST2.csv")
    assert sale_lookup.sales_waiting_for_card(session) == []


def test_an_ebay_card_that_never_came_back_stops_counting_as_income(session, approver):
    card, sale = ebay_sale(session, approver)
    card.lot = "TEST lot"
    assert (
        problems.return_received(session, approver, sale_item_id=sale.items[0].id, condition_ok=False, entry_date=DAY)
        is None
    )
    assert card.status == CardStatus.LOST
    (lot,) = lots.lot_figures(session)
    # The $5.63 shipping less $8.19 fees and the $5.63 label are left once the $50.00 price has gone back.
    assert (lot.cards_lost, lot.received_cents) == (1, 563 - 819 - 563)


@pytest.mark.parametrize("through_refund", [True, False])
def test_losing_one_card_of_a_group_keeps_the_rest_in_stock(session, approver, through_refund):
    group = stock(session, approver, cost_cents=1000, group_count=3)
    sale = direct_sale(session, approver, group)
    refund(session, approver, sale, 4000, card_coming_back=not through_refund)
    if not through_refund:
        problems.return_received(session, approver, sale_item_id=sale.items[0].id, condition_ok=False, entry_date=DAY)
    assert sale.items[0].outcome == SaleItemOutcome.LOST_OR_REFUNDED
    assert (group.status, group.group_count, group.cost_cents) == (CardStatus.HOLD, 2, 667)


def test_the_accountant_cannot_mark_a_return(session, approver):
    sale = direct_sale(session, approver, stock(session, approver))
    with pytest.raises(PermissionDenied):
        problems.return_received(
            session,
            get_user(session, "test-accountant"),
            sale_item_id=sale.items[0].id,
            condition_ok=True,
            entry_date=DAY,
        )


def test_sales_over_http(client):
    headers = sign_in(client, "test-approver")
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": "TEST card", "price_cents": 1500}],
        "cards_total_cents": 1500,
        "payment": {"method": "bank"},
    }
    card = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"][0]
    body = {
        "entry_date": "2026-12-15",
        "reference": "Direct sale to TEST buyer",
        "cards": [{"card_id": card["id"], "price_cents": 4000}],
        "payment_method": "paypal",
        "buyer_state": "MI",
        "shipping_cents": 500,
    }
    sold = client.post("/api/bookkeeping/events/direct-sale", json=body, headers=headers).json()
    (sale,) = client.get("/api/bookkeeping/sale-records?search=test buyer", headers=headers).json()
    assert (sale["reference"], sale["can_refund"], sale["has_fees"]) == ("Direct sale to TEST buyer", True, True)
    assert (sale["items"][0]["serial"], sale["items"][0]["waiting"]) == (card["serial"], False)
    assert client.get("/api/bookkeeping/sale-records?waiting=true", headers=headers).json() == []
    refund_body = {
        "entry_date": "2026-12-16",
        "refunds": [{"sale_item_id": sale["items"][0]["id"], "amount_cents": 4000}],
    }
    path = f"/api/bookkeeping/events/sales/{sold['sale_id']}/refund"
    assert client.post(path, json=refund_body, headers=headers).status_code == 200
    (waiting,) = client.get("/api/bookkeeping/sale-records?waiting=true", headers=headers).json()
    assert waiting["items"][0]["waiting"] is True
    assert client.get("/api/bookkeeping/sale-records").status_code == 401
