"""Hearing about eBay sales before the payout (#231, step 3), with a stand-in for eBay. Made-up data only."""

from datetime import date

import pytest
from sqlalchemy import select

from cardlot.errors import BookkeepingError
from cardlot.models import Card, CardStatus, Channel, EbayConnection, Notification, Sale, SaleItem, WhatnotShowPlan
from cardlot.services import cards, ebay_account, ebay_orders


class FakeEbay:
    environment = "production"

    def __init__(self):
        self.orders = []

    def seller_token(self, _refresh_token, _scopes=()):
        return "TEST-token"

    def changed_orders(self, _token, _since):
        return self.orders


def order(serial, cancelled=False):
    state = "CANCELED" if cancelled else "NONE_REQUESTED"
    return {"orderId": "TEST-ORDER-1", "cancelStatus": {"cancelState": state}, "lineItems": [{"sku": serial}]}


@pytest.fixture
def card(session, monkeypatch):
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    card = Card(serial="CL-000001", description="2023 TEST Rookie", cost_cents=500, status=CardStatus.LISTED)
    session.add(card)
    session.flush()
    return card


def titles(session):
    return [n.title for n in session.scalars(select(Notification).order_by(Notification.id))]


def test_a_card_sold_on_ebay_cannot_leave_another_way_and_a_cancel_frees_it(session, card):
    plan = WhatnotShowPlan(cards=[{"card_id": card.id, "listed": "9"}])
    session.add(plan)
    ebay = FakeEbay()
    ebay.orders = [order(card.serial)]
    ebay_orders.check_orders(session, ebay)
    ebay_orders.check_orders(session, ebay)  # the same order again says nothing new
    assert plan.cards == []
    assert titles(session) == ["CL-000001 sold on eBay"]
    with pytest.raises(BookkeepingError, match="Sold on eBay, waiting for payout"):
        cards.card_leaving(session, [card], Channel.IN_PERSON)
    assert cards.card_leaving(session, [card], Channel.EBAY) == [card]  # the payout may still take it
    ebay.orders = [order(card.serial, cancelled=True)]
    ebay_orders.check_orders(session, ebay)
    assert card.ebay_order_id == ""
    cards.card_leaving(session, [card], Channel.IN_PERSON)


def test_an_order_for_a_card_that_already_left_says_it_sold_twice_once(session, card):
    card.status, card.sold_channel = CardStatus.SOLD, Channel.IN_PERSON
    ebay = FakeEbay()
    ebay.orders = [order(card.serial)]
    ebay_orders.check_orders(session, ebay)
    ebay_orders.check_orders(session, ebay)
    assert titles(session) == ["Sold twice: CL-000001"]


def test_a_card_that_came_back_after_its_payout_is_not_locked_by_the_old_order(session, card):
    ebay = FakeEbay()
    ebay.orders = [order(card.serial)]
    ebay_orders.check_orders(session, ebay)
    sale = Sale(channel=Channel.EBAY, sale_date=date(2026, 12, 15), order_number="TEST-ORDER-1")
    session.add(SaleItem(sale=sale, card=card, price_cents=900, cost_cents=500))
    cards.take_one_sold(card, Channel.EBAY)  # the payout books it
    cards.put_back(card, 500)  # and the buyer sends it back
    ebay_orders.check_orders(session, ebay)  # eBay still lists the old order
    assert card.ebay_order_id == ""
    cards.card_leaving(session, [card], Channel.IN_PERSON)
