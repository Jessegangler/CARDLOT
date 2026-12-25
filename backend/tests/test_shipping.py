"""The shipping watch (#153): which sold cards still have to ship. Every sale and card here is made up."""

from datetime import date, timedelta

import pytest
from conftest import TEST_PASSWORD, get_user, sign_in
from sqlalchemy import select

from cardlot.db import init_db
from cardlot.errors import BookkeepingError
from cardlot.models import (
    Card,
    CardStatus,
    Channel,
    Payout,
    PayoutLine,
    Role,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
    ShippingWatchStart,
    ShowResult,
    ShowStatus,
    WhatnotShow,
    WhatnotShowCard,
)
from cardlot.services import history, problems, sabo_watches, sales, shipping
from cardlot.services.accounts import PaymentMethod
from cardlot.services.auth import create_user
from cardlot.services.shipping import Kind

START = date(2026, 12, 1)
TODAY = date(2026, 12, 20)
SOLD = date(2026, 12, 10)


@pytest.fixture
def db(session):
    session.scalars(select(ShippingWatchStart)).one().started_on = START
    session.flush()
    return session


def card(db, name, status=CardStatus.SOLD, channel=None):
    made = Card(serial=name, description=f"TEST {name}", cost_cents=500, status=status, sold_channel=channel)
    db.add(made)
    db.flush()
    return made


def sale(db, name, channel=Channel.DIRECT, sold=SOLD, cards=1, outcome=SaleItemOutcome.SOLD, refunded=0, **more):
    items = [
        SaleItem(
            card=card(db, f"{name}{number}"), price_cents=1000, cost_cents=500, outcome=outcome, refunded_cents=refunded
        )
        for number in range(1, cards + 1)
    ]
    more = {"payment_method": "paypal", "shipping_cents": 500, **more}
    made = Sale(channel=channel, sale_date=sold, items=items, **more)
    db.add(made)
    db.flush()
    return made


def show_card(db, show, name, bundle=None, result=ShowResult.SOLD):
    sold = result == ShowResult.SOLD
    of = card(db, name, CardStatus.SOLD if sold else CardStatus.HOLD, Channel.WHATNOT if sold else None)
    show.cards.append(WhatnotShowCard(card_id=of.id, listed_cents=1000, result=result, bundle=bundle))
    db.flush()


def a_show(db, day=SOLD, status=ShowStatus.DONE):
    show = WhatnotShow(name="TEST stream", show_date=day, status=status)
    db.add(show)
    return show


def to_ship(db):
    return [[each.serial or each.description for each in row.cards] for row in shipping.watch(db, TODAY).to_ship]


def test_only_sales_that_go_in_the_mail_are_listed_oldest_first(db):
    sale(db, "DM", sold=date(2026, 12, 12))
    sale(db, "EBAY", Channel.EBAY, sold=date(2026, 12, 11), payment_method="ebay", order_number="TEST-1")
    sale(db, "NOSHIP", sold=date(2026, 12, 13), shipping_cents=0)
    sale(db, "PARTREFUND", sold=date(2026, 12, 14), refunded=400)
    sale(db, "CASH", payment_method="show_cash", shipping_cents=0)
    sale(db, "SHOW", Channel.IN_PERSON)
    sale(db, "SELLER", Channel.CONSIGNMENT)
    sale(db, "TRADE", Channel.TRADE)
    sale(db, "CANCELLED", outcome=SaleItemOutcome.CANCELLED, refunded=1000)
    sale(db, "RETURNED", outcome=SaleItemOutcome.RETURNED, refunded=1000)
    sale(db, "LOST", outcome=SaleItemOutcome.LOST_OR_REFUNDED, refunded=1000)
    sale(db, "REFUNDED", refunded=1000)
    db.add(card(db, "GIVEN", CardStatus.GIVEN_AWAY))
    assert to_ship(db) == [["EBAY1"], ["DM1"], ["NOSHIP1"], ["PARTREFUND1"]]
    ebay, dm, no_shipping, _ = shipping.watch(db, TODAY).to_ship
    assert (dm.channel, dm.sold_date, dm.days_waiting, dm.note) == ("DM or direct sale", date(2026, 12, 12), 8, "")
    assert ebay.channel == "eBay" and ebay.note == shipping.NOTE_EBAY
    assert no_shipping.note == shipping.NOTE_NO_SHIPPING


def test_an_ebay_order_refunded_in_its_payout_leaves_the_list(db):
    sale(db, "EBAY", Channel.EBAY, payment_method="ebay", order_number="TEST-1")
    payout = Payout(channel=Channel.EBAY, payout_ref="TEST-P", payout_date=SOLD, deposit_date=SOLD, net_cents=0)
    payout.lines = [PayoutLine(row_number=1, kind="label", raw_type="", order_number="TEST-1", net_cents=-500)]
    db.add(payout)
    db.flush()
    [row] = shipping.watch(db, TODAY).to_ship
    assert row.note == shipping.NOTE_EBAY_LABEL
    payout.lines.append(
        PayoutLine(row_number=2, kind="refund", raw_type="", order_number="TEST-1", item_cents=-1000, net_cents=-1000)
    )
    db.flush()
    assert to_ship(db) == []


def test_whatnot_cards_ship_once_results_are_saved_and_a_two_for_one_is_one_row(db):
    done, planned = a_show(db), a_show(db, status=ShowStatus.OPEN)
    show_card(db, done, "A", bundle=1)
    show_card(db, done, "B", bundle=1)
    show_card(db, done, "C")
    show_card(db, done, "UNSOLD", result=ShowResult.NO_BIDS)
    show_card(db, planned, "NOTYET")
    assert to_ship(db) == [["A", "B"], ["C"]]
    user = get_user(db, "test-partner")
    pair = shipping.watch(db, TODAY).to_ship[0]
    shipping.mark_shipped(db, user, Kind.WHATNOT, pair.id, TODAY)
    assert to_ship(db) == [["C"]]
    shipping.undo_shipped(db, user, Kind.WHATNOT, pair.id, TODAY)
    assert to_ship(db) == [["A", "B"], ["C"]]


def test_sales_from_before_the_watch_never_flood_the_list(db):
    for number in range(30):
        sale(db, f"OLD{number}-", sold=START - timedelta(days=1 + number))
    show_card(db, a_show(db, day=START - timedelta(days=1)), "OLDSHOW")
    # An old payout that is brought in now is dated then, so it stays off too.
    sale(db, "OLDPAYOUT", Channel.EBAY, sold=date(2026, 6, 1), order_number="TEST-OLD")
    sale(db, "NEW", sold=START)
    assert to_ship(db) == [["NEW1"]]
    db.commit()
    init_db(db.get_bind())  # a later start keeps the first day
    assert db.scalars(select(ShippingWatchStart.started_on)).all() == [START]


def test_one_sale_is_one_click_with_who_and_when_and_can_be_undone(db):
    several = sale(db, "S", cards=3)
    several.pile_items = [SalePileItem(description="TEST commons", count=5, price_cents=500, cost_cents=0)]
    db.flush()
    user = get_user(db, "test-partner")
    assert to_ship(db) == [["S1", "S2", "S3", "5 x TEST commons"]]
    shipping.mark_shipped(db, user, Kind.SALE, several.id, TODAY)
    assert to_ship(db) == []
    [shipped] = shipping.watch(db, TODAY).shipped
    assert shipped.shipped_by == "test-partner" and shipped.shipped_at is not None
    with pytest.raises(BookkeepingError, match="already marked"):
        shipping.mark_shipped(db, user, Kind.SALE, several.id, TODAY)
    shipping.undo_shipped(db, user, Kind.SALE, several.id, TODAY)
    assert several.shipped_at is None and several.shipped_by_id is None
    assert len(to_ship(db)) == 1 and shipping.watch(db, TODAY).shipped == []
    with pytest.raises(BookkeepingError):
        shipping.undo_shipped(db, user, Kind.SALE, several.id, TODAY)
    said = history.find(db, history.HistoryFilter(area="Shipping"), limit=10).events
    assert [event.text for event in said] == [
        "Took back that it shipped: S1 TEST S1 and 3 more, DM or direct sale",
        "Marked as shipped: S1 TEST S1 and 3 more, DM or direct sale",
    ]


def test_a_real_sale_that_is_cancelled_leaves_the_list(db):
    user = get_user(db, "test-approver")
    booked = sales.record_direct_sale(
        db,
        user,
        entry_date=SOLD,
        reference="Direct sale to TEST Buyer",
        cards=[sales.SoldCard(card(db, "DM", CardStatus.HOLD).id, 2000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
        shipping_cents=500,
    )
    db.refresh(booked)
    assert to_ship(db) == [["DM"]]
    problems.cancel_sale(db, user, sale_id=booked.id, entry_date=TODAY)
    assert to_ship(db) == []


def test_sabo_reminds_after_the_days_set(db):
    sale(db, "OLDER", cards=2, sold=TODAY - timedelta(days=3))
    sale(db, "FRESH", sold=TODAY - timedelta(days=1))
    sabo_watches.run_checks(db, TODAY)
    lines = {found.watch.key: found.text for found in sabo_watches.suggestions(db, get_user(db, "test-partner"), TODAY)}
    assert lines["still_to_ship"] == "2 sold cards still have to ship after 2 days or more"
    sabo_watches.change_watch(db, get_user(db, "test-partner"), "still_to_ship", number=5)
    sabo_watches.run_checks(db, TODAY)
    assert "still_to_ship" not in {
        found.watch.key for found in sabo_watches.suggestions(db, get_user(db, "test-partner"), TODAY)
    }


def test_any_partner_can_click_it_and_the_accountant_cannot(client):
    with client.app.state.session_factory() as db:
        create_user(db, "test-partner", TEST_PASSWORD, Role.PARTNER)
        sale_id = sale(db, "DM", sold=date.today()).id
        db.commit()
    accountant, partner = sign_in(client, "test-accountant"), sign_in(client, "test-partner")
    [row] = client.get("/api/sabo/shipping", headers=accountant).json()["to_ship"]
    assert (row["kind"], row["id"], row["cards"][0]["serial"]) == ("sale", sale_id, "DM1")
    url = f"/api/sabo/shipping/sale/{sale_id}/shipped"
    assert client.post(url, headers=accountant).status_code == 403
    assert client.post(url, headers=partner).json() == {"shipped": True}
    assert client.delete(url, headers=accountant).status_code == 403
    listed = client.get("/api/sabo/shipping", headers=partner).json()
    assert listed["to_ship"] == [] and listed["shipped"][0]["shipped_by"] == "test-partner"
    assert client.delete(url, headers=partner).json() == {"shipped": False}
    assert client.post("/api/sabo/shipping/sale/999/shipped", headers=partner).status_code == 404
