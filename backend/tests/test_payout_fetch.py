"""Payouts fetched from eBay (#229), with a stand-in for eBay. Made-up data: B10 F case 1, as eBay's answers."""

from datetime import date, timedelta

import pytest
from conftest import get_user, lines_by_account
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from cardlot import us_time
from cardlot.ebay import NOT_APPROVED, EbayError
from cardlot.errors import ImportRefused
from cardlot.models import (
    Card,
    CardStatus,
    Channel,
    EbayConnection,
    EbayHealth,
    JournalEntry,
    Notification,
    Payout,
    PayoutStatus,
    Sale,
    utcnow,
)
from cardlot.services import ebay_account, ebay_health, ebay_orders, ebay_payouts, payout_fetch, purchases
from cardlot.services.accounts import PaymentMethod


def amount(value):
    return {"value": value, "currency": "USD"}


def label(order, value):
    return {
        "transactionType": "SHIPPING_LABEL",
        "bookingEntry": "DEBIT",
        "amount": amount(value),
        "orderId": order,
        "transactionDate": "2026-12-11T17:00:00.000Z",
    }


class FakeEbay:
    environment = "production"
    client_secret = "TEST-secret"

    def __init__(self, ad_fee="0.00"):
        fees = [
            {"feeType": "FINAL_VALUE_FEE_FIXED_PER_ORDER", "amount": amount("0.40")},
            {"feeType": "FINAL_VALUE_FEE", "amount": amount("7.79")},
        ]
        if ad_fee != "0.00":
            fees.append({"feeType": "TEST_NEW_FEE", "amount": amount(ad_fee)})
        self.sale = {
            "transactionType": "SALE",
            "bookingEntry": "CREDIT",
            "amount": amount("47.44"),
            "orderId": "TEST-ORDER-1",
            "transactionDate": "2026-12-10T17:00:00.000Z",
            "orderLineItems": [{"lineItemId": "TEST-LINE-1", "marketplaceFees": fees}],
        }

    def seller_token(self, _refresh_token, _scopes=()):
        return "TEST-token"

    def payouts(self, _token, _since):
        return [{"payoutId": "TEST-PAYOUT-1", "payoutDate": "2026-12-15T17:00:00.000Z", "amount": amount("41.03")}]

    def payout_transactions(self, _token, _payout_id):
        return [self.sale, label("TEST-ORDER-1", "5.63"), label("TEST-ORDER-0", "0.78")]

    def order(self, _token, _order_id):
        line = {
            "lineItemId": "TEST-LINE-1",
            "legacyItemId": "TEST-ITEM-1",
            "sku": "CL-000001",
            "title": "2023 TEST Rookie",
            "quantity": 1,
            "lineItemCost": amount("50.00"),
            "deliveryCost": {"shippingCost": amount("5.63")},
        }
        address = {"contactAddress": {"stateOrProvince": "MI"}}
        return {"lineItems": [line], "fulfillmentStartInstructions": [{"shippingStep": {"shipTo": address}}]}


@pytest.fixture
def approver(session, monkeypatch):
    user = get_user(session, "test-approver")
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 11, 1),
        reference="TEST stock",
        cards=[purchases.NewCard("2023 TEST Rookie", 5000)],
        cards_total_cents=5000,
        payment=purchases.Payment(PaymentMethod.BANK),
    )
    return user


def test_a_fetched_payout_books_the_same_entries_as_its_file_and_only_once(session, approver):
    ebay = FakeEbay()
    found = payout_fetch.fetch_payouts(session, ebay, approver, None)
    assert found.problems == []
    [payout] = found.added
    assert payout.status == PayoutStatus.POSTED
    assert lines_by_account(session.get(JournalEntry, payout.entry_id)) == {
        "4000": -5000,
        "4110": -563,
        "6041": 819,
        "5300": 641,
        "JLJCARDLOT LLC": 4103,
    }
    assert lines_by_account(session.get(JournalEntry, payout.cogs_entry_id)) == {"5000": 5000, "1290": -5000}
    again = payout_fetch.fetch_payouts(session, ebay, approver, None)
    assert (again.added, again.already_booked) == ([], 1)
    with pytest.raises(ImportRefused, match="already booked"):
        ebay_payouts.import_ebay_file(
            session, approver, payout_fetch.as_file(ebay, "t", ebay.payouts("t", None)[0], us_time.EASTERN)
        )


def test_a_payout_is_dated_by_the_business_own_clock():
    ebay = FakeEbay()
    # Just past midnight on New Year's in the East, still the old year in the West.
    sent = {"payoutId": "TEST-PAYOUT-1", "payoutDate": "2027-01-01T06:00:00.000Z", "amount": amount("41.03")}
    assert b"Jan 01, 2027" in payout_fetch.as_file(ebay, "t", sent, us_time.EASTERN)
    assert b"Dec 31, 2026" in payout_fetch.as_file(ebay, "t", sent, us_time.ZONES["pacific"])


def test_a_fee_cardlot_does_not_know_waits_for_jesse(session, approver):
    ebay = FakeEbay(ad_fee="1.00")
    ebay.sale["amount"] = amount("46.44")
    ebay.payouts = lambda *_: [
        {"payoutId": "TEST-PAYOUT-1", "payoutDate": "2026-12-15T17:00:00.000Z", "amount": amount("40.03")}
    ]
    [payout] = payout_fetch.fetch_payouts(session, ebay, approver, None).added
    assert payout.status == PayoutStatus.DRAFT
    assert "-100 cents held in 9000" in payout.lines[0].review_reason


# By itself, once an hour


def an_earlier_payout(session):
    """Someone brought one in before, so CARDLOT goes on from there."""
    earlier = {"channel": Channel.EBAY, "payout_ref": "TEST-PAYOUT-0", "net_cents": 0, "status": PayoutStatus.POSTED}
    session.add(Payout(payout_date=date(2026, 12, 1), deposit_date=date(2026, 12, 2), **earlier))
    session.flush()


def test_by_itself_a_payout_comes_in_once_as_a_draft_that_jesse_approves(session, approver):
    an_earlier_payout(session)
    for _ in range(2):
        payout_fetch.bring_in_new(session, FakeEbay(), None)
    [payout] = session.scalars(select(Payout).where(Payout.payout_ref == "TEST-PAYOUT-1"))
    assert payout.status == PayoutStatus.DRAFT and not payout.failed_checks
    [notice] = session.scalars(select(Notification))
    assert notice.title == "eBay payout TEST-PAYOUT-1 came in: $41.03"
    ebay_payouts.approve_payout(session, approver, payout)
    assert payout.status == PayoutStatus.POSTED


def test_connecting_ebay_alone_brings_in_nothing(session, approver):
    payout_fetch.bring_in_new(session, FakeEbay(), None)
    assert session.scalars(select(Payout)).all() == []


def test_a_card_locked_by_its_order_gets_one_sale_and_one_cost(session, approver):
    card = session.scalars(select(Card)).one()
    ebay_orders.sold_by_hand(session, None, approver, card, "00-00000-00001")
    [payout] = payout_fetch.fetch_payouts(session, FakeEbay(), approver, None).added
    assert payout.status == PayoutStatus.POSTED and card.status == CardStatus.SOLD
    assert session.scalar(select(func.count(Sale.id))) == 1
    assert lines_by_account(session.get(JournalEntry, payout.cogs_entry_id)) == {"5000": 5000, "1290": -5000}


def test_payouts_that_stop_coming_in_are_said_without_blaming_the_listings(session, approver):
    an_earlier_payout(session)
    ebay = FakeEbay()

    def refuse(*_):
        raise EbayError(NOT_APPROVED, "TEST", 400)

    ebay.seller_token = refuse
    session.commit()
    factory = sessionmaker(bind=session.get_bind(), expire_on_commit=False)
    ebay_orders.look_for_payouts(factory, ebay, None)
    session.expire_all()
    assert ebay_health.problem_now(session) is None  # a few tries first
    session.scalars(select(EbayHealth)).one().payouts_failing_since = utcnow() - timedelta(hours=4)
    session.flush()
    problem = ebay_health.problem_now(session)
    assert problem.kind == ebay_health.PAYOUTS and "drop the payout file" in problem.body
    ebay_health.payouts_came(session)
    session.flush()
    assert ebay_health.problem_now(session) is None


@pytest.mark.parametrize(("code", "goes_on"), [("CONNECTION_FAILED", False), ("TEST-one-payout", True)])
def test_ebay_going_away_halfway_is_a_failed_look_but_one_bad_payout_is_not(session, approver, code, goes_on):
    an_earlier_payout(session)
    ebay = FakeEbay()

    def refuse(*_):
        raise EbayError(code, "TEST", 0)

    ebay.payout_transactions = refuse
    session.commit()
    factory = sessionmaker(bind=session.get_bind(), expire_on_commit=False)
    ebay_orders.look_for_payouts(factory, ebay, None)
    session.expire_all()
    row = session.scalars(select(EbayHealth)).one()
    assert (row.payouts_failing_since is None) == goes_on
    assert len(session.scalars(select(Notification)).all()) == (1 if goes_on else 0)
