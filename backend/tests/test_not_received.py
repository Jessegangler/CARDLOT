"""Buyers who tell eBay that a card never arrived (#318), with a stand-in for eBay. Made-up data only."""

from datetime import timedelta

import pytest
from conftest import get_user
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker
from test_sale_lookup import ebay_sale

from cardlot.ebay import NOT_APPROVED, EbayError, NotReceivedRequest
from cardlot.errors import NotFound
from cardlot.models import (
    CardStatus,
    EbayConnection,
    JournalEntry,
    LostCard,
    Notification,
    NotReceived,
    NotReceivedState,
    utcnow,
)
from cardlot.services import ebay_account, ebay_health, ebay_orders, not_received


class FakeEbay:
    environment = "production"

    def __init__(self, order_id):
        self.order_id, self.closed, self.refuses = order_id, False, None
        self.answer = {"orderPaymentStatus": "PAID", "lineItems": [{"quantity": 1}]}

    def seller_token(self, _refresh_token, scopes=()):
        if self.refuses:
            raise self.refuses
        return "TEST-token"

    def not_received_requests(self, _token, _since):
        return [NotReceivedRequest("TEST-1", self.order_id, utcnow() - timedelta(days=2), self.closed)]

    def order(self, _token, _order_id):
        return self.answer


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def sold(session, approver, monkeypatch):
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    return ebay_sale(session, approver)


@pytest.fixture
def ebay(sold):
    return FakeEbay(sold[1].order_number)


def state(session):
    return session.scalars(select(NotReceived)).one().state


def test_an_open_request_shows_on_the_card_and_changes_nothing(session, sold, ebay):
    card, _sale = sold
    not_received.check(session, ebay)
    not_received.check(session, ebay)
    (shown,) = not_received.shown(session)
    assert [one.serial for one in shown.cards] == [card.serial]
    assert not_received.opened_on(session, card) == shown.opened_on
    assert card.status == CardStatus.SOLD
    told = session.scalars(select(Notification).where(Notification.kind == "ebay_not_received")).all()
    assert [one.title for one in told] == [f"A buyer says {card.serial} hasn't arrived"]


def test_refunded_in_full_the_card_is_lost_and_its_claim_shows(session, sold, ebay):
    card, _sale = sold
    not_received.check(session, ebay)
    entries = session.scalar(select(func.count(JournalEntry.id)))
    ebay.closed, ebay.answer["orderPaymentStatus"] = True, "FULLY_REFUNDED"
    not_received.check(session, ebay)
    not_received.check(session, ebay)
    assert (card.status, state(session)) == (CardStatus.LOST, NotReceivedState.LOST)
    assert session.scalar(select(func.count(JournalEntry.id))) == entries  # nothing is booked
    assert len(session.scalars(select(LostCard).where(LostCard.card_id == card.id)).all()) == 1
    assert not_received.shown(session) == [] and not_received.opened_on(session, card) is None


def test_closed_without_a_refund_the_mark_goes_away(session, sold, ebay):
    not_received.check(session, ebay)
    ebay.closed = True
    ebay.answer["paymentSummary"] = {"refunds": [{"refundStatus": "PENDING"}]}
    not_received.check(session, ebay)
    assert state(session) == NotReceivedState.WAITING
    ebay.answer["paymentSummary"] = {"refunds": []}
    not_received.check(session, ebay)
    assert (sold[0].status, state(session)) == (CardStatus.SOLD, NotReceivedState.ENDED)
    assert not_received.shown(session) == []


@pytest.mark.parametrize(
    "answer",
    [
        {"orderPaymentStatus": "PARTIALLY_REFUNDED"},
        {"lineItems": [{"quantity": 1}, {"quantity": 1}]},
        {"lineItems": [{"quantity": 2}]},
    ],
)
def test_in_doubt_a_person_says_which_card(session, approver, sold, ebay, answer):
    ebay.closed = True
    ebay.answer = {"orderPaymentStatus": "FULLY_REFUNDED", "lineItems": [{"quantity": 1}]} | answer
    not_received.check(session, ebay)
    assert (sold[0].status, state(session)) == (CardStatus.SOLD, NotReceivedState.LOOK)
    not_received.done(session, approver, "TEST-1")
    assert not_received.shown(session) == []
    with pytest.raises(NotFound):
        not_received.done(session, approver, "TEST-1")


def test_a_refund_before_the_payout_waits_for_the_sale(session, sold, ebay):
    ebay.order_id, ebay.closed = "TEST-UNKNOWN", True
    ebay.answer["orderPaymentStatus"] = "FULLY_REFUNDED"
    not_received.check(session, ebay)
    assert (sold[0].status, state(session)) == (CardStatus.SOLD, NotReceivedState.WAITING)
    sold[1].order_number = "TEST-UNKNOWN"  # its payout came in
    not_received.check(session, ebay)
    assert (sold[0].status, state(session)) == (CardStatus.LOST, NotReceivedState.LOST)


def test_without_the_permission_only_the_lost_cards_say_so(session, sold, ebay):
    session.commit()
    factory = sessionmaker(bind=session.get_bind(), expire_on_commit=False)
    ebay.refuses = EbayError(NOT_APPROVED, "eBay hasn't approved this.")
    ebay_orders.look_for_not_received(factory, ebay)
    session.expire_all()
    assert "approved" in ebay_health.not_received_problem(session)
    ebay.refuses = None
    ebay_orders.look_for_not_received(factory, ebay)
    session.expire_all()
    assert ebay_health.not_received_problem(session) == ""
