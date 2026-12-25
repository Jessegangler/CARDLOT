"""Every way to sell on eBay comes in right (#476), from orders and from payout files. Made-up data only; the figures are
worked out by hand."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account
from sqlalchemy import select

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.models import CardStatus, Channel, EbayConnection, JournalEntry, Notification, PayoutStatus, SaleItem
from cardlot.services import cards, ebay_account, ebay_orders, ebay_payouts, problems, purchases
from cardlot.services.accounts import PaymentMethod

COLUMNS = [
    "Transaction creation date",
    "Type",
    "Order number",
    "Net amount",
    "Payout date",
    "Payout ID",
    "Item ID",
    "Item title",
    "Custom label",
    "Quantity",
    "Item subtotal",
    "Shipping and handling",
    "Final Value Fee - fixed",
    "Final Value Fee - variable",
    "Gross transaction amount",
    "Description",
]
ORDER_ID = "TEST-ORDER-1"


def payout_file(*rows, ref="TEST-PAYOUT-1"):
    """Each row is what differs from an empty one, by column name."""
    lines = [",".join(COLUMNS)]
    for row in rows:
        whole = {
            "Transaction creation date": '"Dec 10, 2026"',
            "Payout date": '"Dec 15, 2026"',
            "Payout ID": ref,
            "Type": "Order",
            "Order number": ORDER_ID,
            **row,
        }
        lines.append(",".join(str(whole.get(column, "--")) for column in COLUMNS))
    return "\n".join(lines) + "\n"


def sale_row(label="", item="9.00", shipping="1.00", fee="-1.30", net="8.70", quantity=1, **more):
    return {
        "Custom label": label or "--",
        "Quantity": quantity,
        "Item subtotal": item,
        "Shipping and handling": shipping,
        "Final Value Fee - variable": fee,
        "Net amount": net,
        **more,
    }


class FakeEbay:
    environment = "production"

    def __init__(self):
        self.orders = []

    def seller_token(self, _refresh_token, _scopes=()):
        return "TEST-token"

    def changed_orders(self, _token, _since):
        return self.orders


def order(*lines, cancelled=False, order_id=ORDER_ID):
    state = "CANCELED" if cancelled else "NONE_REQUESTED"
    return {"orderId": order_id, "cancelStatus": {"cancelState": state}, "lineItems": list(lines)}


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def ebay(session, monkeypatch):
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    return FakeEbay()


def stock(session, user, cost_cents, description="2023 TEST Base", count=1):
    return purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 11, 1),
        reference="TEST stock",
        cards=[purchases.NewCard(description, cost_cents, count)],
        cards_total_cents=cost_cents,
        payment=purchases.Payment(PaymentMethod.BANK),
    ).cards[0]


def check(session, ebay, *orders):
    ebay.orders = list(orders)
    ebay_orders.check_orders(session, ebay)


def booked(session, payout):
    entries = [session.get(JournalEntry, entry_id) for entry_id in (payout.entry_id, payout.cogs_entry_id) if entry_id]
    return [lines_by_account(entry) for entry in entries]


def titles(session):
    return [note.title for note in session.scalars(select(Notification).order_by(Notification.id))]


# Several of the same card


def check_three_of_ten_are_booked(session, group, payout):
    """Three of ten that cost $10.00 together sell for $9.00 and $1.00 shipping, less $1.30: $8.70, cost $3.00."""
    assert payout.status == PayoutStatus.POSTED
    assert booked(session, payout) == [
        {"4000": -900, "4110": -100, "6041": 130, "JLJCARDLOT LLC": 870},
        {"5000": 300, "1290": -300},
    ]
    assert (group.group_count, group.cost_cents) == (7, 700)
    items = session.scalars(select(SaleItem)).all()
    assert [(item.price_cents, item.cost_cents, item.net_after_fees_cents) for item in items] == [(300, 100, 290)] * 3


def test_several_of_a_group_come_out_once_when_the_order_comes_first(session, approver, ebay):
    group = stock(session, approver, 1000, count=10)
    three = order({"sku": group.serial, "quantity": 3})
    check(session, ebay, three)
    check(session, ebay, three)  # the same order again
    assert titles(session) == [f"3 x {group.serial} sold on eBay"]
    assert group.group_count == 10  # nothing moves before the payout
    file = payout_file(sale_row(group.serial, quantity=3))
    (payout,) = ebay_payouts.import_ebay_file(session, approver, file)
    check_three_of_ten_are_booked(session, group, payout)
    with pytest.raises(ImportRefused, match="already booked"):
        ebay_payouts.import_ebay_file(session, approver, file)
    check(session, ebay, three)
    cards.card_leaving(session, [group], Channel.DIRECT, whole_groups=True)  # nothing of it waits any more


def test_several_of_a_group_come_out_once_when_the_file_comes_first(session, approver, ebay):
    group = stock(session, approver, 1000, count=10)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(group.serial, quantity=3)))
    check(session, ebay, order({"sku": group.serial, "quantity": 3}))
    check_three_of_ten_are_booked(session, group, payout)
    assert titles(session) == []
    cards.card_leaving(session, [group], Channel.DIRECT, whole_groups=True)


def test_uneven_cents_of_several_cards_add_up(session, approver):
    group = stock(session, approver, 1001, count=3)
    row = sale_row(group.serial, item="10.00", shipping="0.00", fee="-1.01", net="8.99", quantity=3)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(row))
    items = session.scalars(select(SaleItem)).all()
    assert [item.price_cents for item in items] == [334, 333, 333]
    assert sum(item.cost_cents for item in items) == 1001 and group.status == CardStatus.SOLD
    assert sum(item.net_after_fees_cents for item in items) == payout.net_cents == 899


def test_cards_of_a_group_that_ebay_sold_cannot_leave_until_the_order_is_cancelled(session, approver, ebay):
    group = stock(session, approver, 300, count=3)
    check(session, ebay, order({"sku": group.serial, "quantity": 2}))
    cards.card_leaving(session, [group], Channel.IN_PERSON)  # the third may still go
    cards.take_one_sold(group, Channel.IN_PERSON)
    with pytest.raises(BookkeepingError, match="eBay sold 2 of the 2 here"):
        cards.card_leaving(session, [group], Channel.IN_PERSON)
    check(session, ebay, order({"sku": group.serial, "quantity": 2}, cancelled=True))
    cards.card_leaving(session, [group], Channel.IN_PERSON, whole_groups=True)
    assert group.group_count == 2


def test_more_sold_than_a_group_has_asks_once_and_takes_nothing(session, approver, ebay):
    group = stock(session, approver, 200, count=2)
    three = order({"sku": group.serial, "quantity": 3})
    check(session, ebay, three)
    check(session, ebay, three)
    assert titles(session) == [f"eBay sold 3 of {group.serial}, but 2 are left"]
    file = payout_file(sale_row(group.serial, quantity=3))
    (payout,) = ebay_payouts.import_ebay_file(session, approver, file)
    assert payout.status == PayoutStatus.DRAFT and group.group_count == 2
    assert "sold 3 cards at once, but only 2" in payout.lines[0].review_reason
    right = stock(session, approver, 500, count=5)
    ebay_payouts.match_line(session, approver, payout, payout.lines[0].id, right.id)
    assert payout.status == PayoutStatus.POSTED and (group.group_count, right.group_count) == (2, 2)
    check(session, ebay, three)
    assert len(titles(session)) == 1
    cards.card_leaving(session, [group], Channel.DIRECT, whole_groups=True)  # the wrong group is free again


def test_one_of_several_cards_comes_back(session, approver):
    group = stock(session, approver, 1000, count=10)
    ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(group.serial, quantity=3)))
    refund = {"Type": "Refund", "Item subtotal": "-3.00", "Net amount": "-3.00"}
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(refund, ref="TEST-PAYOUT-2"))
    assert booked(session, payout) == [{"4000": 300, "JLJCARDLOT LLC": -300}]
    item = session.scalars(select(SaleItem)).first()
    entry = problems.return_received(
        session, approver, sale_item_id=item.id, condition_ok=True, entry_date=date(2026, 12, 20)
    )
    assert lines_by_account(entry) == {"1290": 100, "5000": -100}
    assert (group.group_count, group.cost_cents) == (8, 800)
