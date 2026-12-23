"""Payouts fetched from eBay (#229), with a stand-in for eBay. Made-up data: B10 F case 1, as eBay's answers."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account

from cardlot.errors import ImportRefused
from cardlot.models import EbayConnection, JournalEntry, PayoutStatus
from cardlot.services import ebay_account, ebay_payouts, payout_fetch, purchases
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
        ebay_payouts.import_ebay_file(session, approver, payout_fetch.as_file(ebay, "t", ebay.payouts("t", None)[0]))


def test_a_fee_cardlot_does_not_know_waits_for_jesse(session, approver):
    ebay = FakeEbay(ad_fee="1.00")
    ebay.sale["amount"] = amount("46.44")
    ebay.payouts = lambda *_: [
        {"payoutId": "TEST-PAYOUT-1", "payoutDate": "2026-12-15T17:00:00.000Z", "amount": amount("40.03")}
    ]
    [payout] = payout_fetch.fetch_payouts(session, ebay, approver, None).added
    assert payout.status == PayoutStatus.DRAFT
    assert "-100 cents held in 9000" in payout.lines[0].review_reason
