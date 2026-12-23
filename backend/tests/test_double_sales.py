"""A card sold on eBay and another way (#231, step 4), with a stand-in for eBay. Made-up data only."""

from datetime import timedelta

import pytest
from conftest import get_user, lines_by_account
from sqlalchemy import func, select
from test_ebay_payouts import entries, payout_file, stock_card

from cardlot.ebay import CONNECTION_FAILED, EbayError
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import (
    Card,
    CardStatus,
    Channel,
    DoubleSale,
    EbayConnection,
    Notification,
    PayoutStatus,
    Sale,
    StillLiveOnEbay,
    utcnow,
)
from cardlot.services import cards, double_sales, ebay_account, ebay_orders, ebay_payouts

ORDER = "TEST-ORDER-1"

# Item $50.00 and $5.63 shipping, both refunded. eBay gives its variable fee back and keeps $0.40.
ORDER_ROW = (
    '"Dec 22, 2026","Order","TEST-ORDER-1","47.44","Dec 24, 2026","TEST-PAYOUT-1","--","TEST-ITEM-1",'
    '"2023 TEST Rookie","CL-000001","50.00","5.63","-0.40","-7.79","55.63","--"'
)
REFUND_ROW = (
    '"Dec 22, 2026","Refund","TEST-ORDER-1","-47.84","Dec 24, 2026","TEST-PAYOUT-1","--","TEST-ITEM-1",'
    '"2023 TEST Rookie","CL-000001","-50.00","-5.63","--","7.79","-55.63","--"'
)
CANCELLED_PAYOUT = payout_file("-0.40", ORDER_ROW, REFUND_ROW)


class FakeEbay:
    """One order, as eBay has it now."""

    environment = "production"

    def __init__(self, serial):
        self.cancel_state, self.refunds, self.down = "NONE_REQUESTED", [], False
        self.serial = serial

    def seller_token(self, _refresh_token, _scopes=()):
        if self.down:
            raise EbayError(CONNECTION_FAILED, "Could not reach eBay.")
        return "TEST-token"

    def order(self, _token, order_id):
        assert order_id == ORDER
        return {
            "orderId": ORDER,
            "creationDate": "2026-12-22T19:12:00.000Z",
            "cancelStatus": {"cancelState": self.cancel_state},
            "pricingSummary": {"total": {"value": "55.63", "currency": "USD"}},
            "paymentSummary": {"refunds": [{"refundStatus": state} for state in self.refunds]},
            "buyer": {"username": "TEST-buyer-name"},
            "lineItems": [{"sku": self.serial, "quantity": 1}],
        }

    def changed_orders(self, token, _since):
        return [self.order(token, ORDER)]


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def card(session, approver, monkeypatch):
    """Sold in person while it was listed on eBay."""
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    card = stock_card(session, approver)
    card.status = CardStatus.LISTED
    sell_in_person(session, card)
    return card


@pytest.fixture
def ebay(card):
    return FakeEbay(card.serial)


def sell_in_person(session, card):
    cards.card_leaving(session, [card], Channel.IN_PERSON)
    cards.take_one_sold(card, Channel.IN_PERSON)
    session.flush()


def only_row(session):
    return session.scalars(select(DoubleSale)).one()


def test_everyone_is_told_and_nothing_is_cancelled_without_a_person(session, card, ebay):
    ebay_orders.check_orders(session, ebay)
    ebay_orders.check_orders(session, ebay)
    (shown,) = double_sales.open_ones(session)
    assert (shown.serial, shown.order_id, shown.order_cents) == (card.serial, ORDER, 5563)
    assert shown.where_sold == "sold in person or at a card show" and shown.cancelled_at is None
    notices = session.scalars(select(Notification)).all()
    assert [(n.title, n.kind) for n in notices] == [(f"Sold twice: {card.serial}", "ebay_sold_twice")]
    row = only_row(session)
    assert "TEST-buyer-name" not in " ".join(str(getattr(row, column.name)) for column in DoubleSale.__table__.columns)


def test_a_cancel_changes_no_card_and_is_done_only_once_ebay_refunded(session, approver, card, ebay):
    ebay_orders.check_orders(session, ebay)
    row = only_row(session)
    with pytest.raises(PermissionDenied):
        double_sales.say_cancelled(session, ebay, get_user(session, "test-accountant"), row.id)
    with pytest.raises(BookkeepingError, match="doesn't show"):
        double_sales.say_cancelled(session, ebay, approver, row.id)
    ebay.cancel_state, ebay.refunds = "CANCELED", ["PENDING"]
    double_sales.say_cancelled(session, ebay, approver, row.id)
    with pytest.raises(BookkeepingError, match="still working on the refund"):
        double_sales.say_refunded(session, approver, row.id)
    ebay.refunds = ["FAILED"]
    ebay_orders.check_orders(session, ebay)
    assert double_sales.open_ones(session)[0].refund_failed
    ebay.refunds = ["REFUNDED"]
    ebay_orders.check_orders(session, ebay)
    assert double_sales.open_ones(session) == [] and row.outcome == double_sales.REFUNDED
    assert (card.status, card.sold_channel, card.ebay_order_id) == (CardStatus.SOLD, Channel.IN_PERSON, "")
    assert double_sales.cancels_last_year(session) == 1


def test_a_cancel_said_while_ebay_is_down_is_checked_later(session, approver, card, ebay):
    ebay_orders.check_orders(session, ebay)
    row = only_row(session)
    ebay.down = True
    double_sales.say_cancelled(session, ebay, approver, row.id)
    assert row.cancelled_at is not None
    ebay.down = False
    ebay_orders.check_orders(session, ebay)  # it wasn't cancelled after all
    assert row.cancelled_at is None and len(double_sales.open_ones(session)) == 1


@pytest.mark.parametrize("payout_first", [False, True])
def test_the_payout_books_no_second_sale_and_no_cost(session, approver, card, ebay, payout_first):
    ebay_orders.check_orders(session, ebay)
    ebay.cancel_state, ebay.refunds = "CANCELED", ["REFUNDED"]
    if payout_first:
        (payout,) = ebay_payouts.import_ebay_file(session, approver, CANCELLED_PAYOUT, "TEST.csv")
        assert payout.status == PayoutStatus.DRAFT and "already sold" in payout.lines[0].review_reason
        ebay_orders.check_orders(session, ebay)
        ebay_payouts.approve_payout(session, approver, payout)
    else:
        ebay_orders.check_orders(session, ebay)
        (payout,) = ebay_payouts.import_ebay_file(session, approver, CANCELLED_PAYOUT, "TEST.csv")
    assert payout.status == PayoutStatus.POSTED
    assert not any(line.review_reason for line in payout.lines)
    payout_entry, cogs_entry = entries(session, payout)
    assert lines_by_account(payout_entry) == {"6041": 40, "JLJCARDLOT LLC": -40}
    assert cogs_entry is None
    assert session.scalar(select(func.count(Sale.id)).where(Sale.channel == Channel.EBAY)) == 0
    assert (card.status, card.sold_channel) == (CardStatus.SOLD, Channel.IN_PERSON)


def test_the_ebay_order_takes_the_card_once_the_other_sale_is_undone(session, approver, card, ebay):
    ebay_orders.check_orders(session, ebay)
    row = only_row(session)
    with pytest.raises(BookkeepingError, match="Undo that first"):
        double_sales.keep_ebay_order(session, approver, row.id)
    cards.put_back(card, 5000)
    double_sales.keep_ebay_order(session, approver, row.id)
    assert card.ebay_order_id == ORDER and row.outcome == double_sales.KEPT
    assert double_sales.cancels_last_year(session) == 0


def test_no_alert_for_what_is_not_a_double_sale(session, card, ebay):
    card.sold_channel = None  # marked Sold in the inventory sheet: nobody knows where
    ebay_orders.check_orders(session, ebay)
    card.sold_channel = Channel.IN_PERSON  # eBay's sale was booked, the card came back, and it sold again
    session.add(Sale(channel=Channel.EBAY, sale_date=utcnow().date(), order_number=ORDER))
    session.flush()
    ebay_orders.check_orders(session, ebay)
    assert double_sales.open_ones(session) == []


def test_a_group_with_copies_left_is_no_double_sale(session, card, ebay):
    card.status, card.sold_channel, card.group_count = CardStatus.LISTED, None, 2
    session.flush()
    ebay_orders.check_orders(session, ebay)
    assert double_sales.open_ones(session) == [] and card.group_count == 2


def test_ebay_is_watched_for_30_minutes_after_a_listed_card_sells_elsewhere(session, card):
    assert ebay_orders.sold_elsewhere_lately(session)
    session.scalars(select(StillLiveOnEbay)).one().left_at = utcnow() - timedelta(minutes=31)
    session.flush()
    assert not ebay_orders.sold_elsewhere_lately(session)
    session.add(Card(serial="CL-000900", description="TEST never listed", cost_cents=1, status=CardStatus.SOLD))
    session.flush()
    assert not ebay_orders.sold_elsewhere_lately(session)
