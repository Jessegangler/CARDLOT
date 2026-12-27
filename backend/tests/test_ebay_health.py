"""When eBay stops working, and every way a card can leave (#231, step 5), with a stand-in for eBay. Made-up data only."""

from datetime import date, timedelta

import pytest
from conftest import get_user
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from test_ebay_payouts import stock_card

from cardlot.ebay import CONNECTION_FAILED, NOT_APPROVED, SIGN_IN_AGAIN, EbayError
from cardlot.errors import BookkeepingError
from cardlot.models import (
    Card,
    CardStatus,
    DoubleSale,
    EbayAutoEnd,
    EbayConnection,
    EbayHealth,
    Notification,
    SaboFinding,
    StillLiveOnEbay,
    utcnow,
)
from cardlot.services import (
    consignments,
    ebay_account,
    ebay_ending,
    ebay_health,
    ebay_orders,
    problems,
    purchases,
    sabo_watches,
    sales,
    whatnot,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.notifications import EBAY_LISTING_NOT_ENDED

DAY = date(2026, 12, 20)
OFFER = "TEST-offer-1"
ORDER = "00-00000-00001"


class FakeEbay:
    environment = "production"

    def __init__(self):
        self.problem, self.end_problem = None, None
        self.withdrawn, self.orders = [], []

    def seller_token(self, _refresh_token, _scopes=()):
        if self.problem:
            raise self.problem
        return "TEST-token"

    def withdraw_offer(self, _token, offer_id):
        if self.end_problem:
            raise self.end_problem
        self.withdrawn.append(offer_id)

    def offer(self, _token, offer_id):
        ended = offer_id in self.withdrawn
        return {
            "status": "UNPUBLISHED" if ended else "PUBLISHED",
            "listing": {"listingStatus": "ENDED" if ended else "ACTIVE", "soldQuantity": 0},
        }

    def changed_orders(self, _token, _since):
        return self.orders

    def order(self, _token, order_id):
        for order in self.orders:
            if order["orderId"] == order_id:
                return order
        raise EbayError("TEST", "eBay refused: no such order", 404)


@pytest.fixture
def ebay():
    return FakeEbay()


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def connected(session, monkeypatch):
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    session.flush()


@pytest.fixture
def card(session, approver):
    card = stock_card(session, approver)
    card.status, card.ebay_item_id, card.ebay_offer_id = CardStatus.LISTED, "110000000001", OFFER
    session.flush()
    return card


@pytest.fixture
def look(session, ebay):
    """One regular check, on the test's own database."""
    session.commit()
    factory = sessionmaker(bind=session.get_bind(), expire_on_commit=False)

    def check():
        session.commit()
        ebay_orders.look_at_ebay(factory, ebay)
        session.expire_all()

    return check


def notices(session):
    query = select(Notification).where(Notification.kind == EBAY_LISTING_NOT_ENDED).order_by(Notification.id)
    return list(session.scalars(query))


def finding(session):
    query = select(SaboFinding).where(SaboFinding.watch == "ebay_stopped", SaboFinding.resolved_at.is_(None))
    return session.scalars(query).first()


# Sabo says when it stops working


@pytest.mark.parametrize(
    ("problem", "reason", "fix"),
    [
        (EbayError(SIGN_IN_AGAIN, "TEST", 400), "The eBay sign-in ended.", "connect eBay again"),
        (EbayError("invalid_client", "TEST", 401), "eBay keys changed", "check CARDLOT's eBay keys"),
        (EbayError(NOT_APPROVED, "TEST", 400), "missing a permission", "add the missing permission"),
    ],
)
def test_it_says_what_stopped_the_cards_and_the_fix_once_and_clears(
    session, connected, card, ebay, look, problem, reason, fix
):
    ebay.problem = problem
    look()
    look()
    [notice] = notices(session)
    assert notice.title.startswith("Sabo can't end eBay listings since ")
    assert reason in notice.body and fix in notice.body and "1 listed card could sell twice" in notice.body
    assert finding(session).count == 1
    ebay.problem = None
    look()
    assert notices(session) == [] and finding(session) is None
    assert ebay_health.last_looked(session) is not None


def test_no_answer_counts_only_after_fifteen_minutes(session, connected, card, ebay, look):
    ebay.problem = EbayError(CONNECTION_FAILED, "Could not reach eBay.")
    look()
    assert notices(session) == []
    session.scalars(select(EbayHealth)).one().failing_since = utcnow() - timedelta(minutes=16)
    look()
    [notice] = notices(session)
    assert "can't reach eBay" in notice.body


def test_never_connected_is_no_failure(session, card, ebay, look):
    ebay.problem = EbayError(SIGN_IN_AGAIN, "TEST", 400)
    look()
    ebay_health.keys_gone(session)
    assert notices(session) == [] and finding(session) is None


def test_the_watch_cannot_be_silenced_while_cards_are_at_risk(session, connected, approver, card, ebay, look):
    ebay.problem = EbayError(SIGN_IN_AGAIN, "TEST", 400)
    look()
    for change in ({"active": False}, {"bell": False}):
        with pytest.raises(BookkeepingError, match="always on"):
            sabo_watches.change_watch(session, approver, "ebay_stopped", **change)
    with pytest.raises(BookkeepingError, match="can't be put off"):
        sabo_watches.not_now(session, approver, finding(session).id, DAY)
    lines = {found.watch.key: found.text for found in sabo_watches.suggestions(session, approver, DAY)}
    assert "The eBay sign-in ended." in lines["ebay_stopped"]


# Ending again what should have ended


def test_a_failed_ending_is_tried_again_and_its_notice_clears(session, connected, approver, card, ebay, look):
    session.add(EbayAutoEnd(is_on=True, changed_at=utcnow() - timedelta(minutes=1)))
    problems.write_off_card(session, approver, card_id=card.id, reason="TEST", entry_date=DAY)
    ebay.end_problem = EbayError(CONNECTION_FAILED, "Could not reach eBay.")
    look()
    row = session.scalars(select(StillLiveOnEbay)).one()
    assert row.ended_at is None and row.end_problem
    [notice] = notices(session)
    assert card.serial in notice.title
    ebay.end_problem = None
    look()
    assert ebay.withdrawn == [OFFER] and row.ended_at is not None and notices(session) == []


def test_turning_the_switch_on_ends_nothing_from_before(session, connected, approver, card, ebay, look):
    problems.write_off_card(session, approver, card_id=card.id, reason="TEST", entry_date=DAY)
    look()
    session.scalars(select(StillLiveOnEbay)).one().left_at = utcnow() - timedelta(hours=1)
    session.add(EbayAutoEnd(is_on=True))
    look()
    assert ebay.withdrawn == []


# Every way a card can leave

BANK = purchases.Payment(PaymentMethod.BANK)


def by_dm(session, user, card):
    sold = [sales.SoldCard(card.id, 2000)]
    sales.record_direct_sale(
        session,
        user,
        entry_date=DAY,
        reference="TEST",
        cards=sold,
        payment_method=PaymentMethod.PAYPAL,
        buyer_state="OH",
    )


def by_trade(session, user, card):
    out, new = [purchases.TradedCard(card.id, 2000)], [purchases.NewCard("TEST new", 2000)]
    purchases.record_trade(session, user, entry_date=DAY, reference="TEST", cards_out=out, cards_in=new)


def to_grading(session, user, card):
    purchases.send_to_grader(
        session,
        user,
        entry_date=DAY,
        reference="TEST",
        card_ids=[card.id],
        fee_per_card_cents=1000,
        shipping_and_insurance_cents=0,
        payment=BANK,
    )


def lost(session, user, card):
    problems.write_off_card(session, user, card_id=card.id, reason="TEST", entry_date=DAY)


def given_away(session, user, card):
    problems.write_off_cards(session, user, card_ids=[card.id], reason="TEST", entry_date=DAY, given_away=True)


def to_a_seller(session, user, card):
    terms = consignments.Terms(due_date=None, fee_basis_points=2000, fee_per_card_cents=None)
    cards = [consignments.CardHandedOver(card.id)]
    consignments.hand_over(session, user, seller="TEST Seller", reach="", start_date=DAY, terms=terms, cards=cards)


def to_whatnot(session, user, card):
    whatnot.create_show(session, user, "TEST stream", DAY, [whatnot.PickedCard(card.id, 1000)])


@pytest.mark.parametrize("leave", [by_dm, by_trade, to_grading, lost, given_away, to_a_seller, to_whatnot])
def test_every_way_out_warns_and_with_the_switch_on_ends_the_listing(session, connected, approver, card, ebay, leave):
    leave(session, approver, card)
    row = session.scalars(select(StillLiveOnEbay)).one()
    assert row.card_id == card.id and row.ended_at is None
    session.add(EbayAutoEnd(is_on=True))
    session.flush()
    ebay_ending.end_left_listings(session, ebay, [row.id])
    assert ebay.withdrawn == [OFFER] and row.ended_at is not None


# "Sold on eBay", by hand


def order_for(card, order_id=ORDER):
    return {"orderId": order_id, "lineItems": [{"sku": card.serial}], "cancelStatus": {"cancelState": "NONE_REQUESTED"}}


def test_a_card_said_to_be_sold_on_ebay_is_locked_without_ebay_and_can_be_freed(session, approver, card):
    with pytest.raises(BookkeepingError, match="order number"):
        ebay_orders.sold_by_hand(session, None, approver, card, "TEST")
    ebay_orders.sold_by_hand(session, None, approver, card, ORDER)
    assert card.ebay_order_id == ORDER
    with pytest.raises(BookkeepingError, match="Sold on eBay, waiting for payout"):
        by_dm(session, approver, card)
    ebay_orders.free_by_hand(session, approver, card)
    by_dm(session, approver, card)
    assert card.status == CardStatus.SOLD


def test_a_typed_order_number_gives_way_to_ebays_own(session, connected, approver, card, ebay, look):
    ebay_orders.sold_by_hand(session, None, approver, card, "00-00000-00009")  # a typo
    ebay.orders = [order_for(card)]
    look()
    assert session.get(Card, card.id).ebay_order_id == ORDER
    assert session.scalars(select(DoubleSale)).all() == []


def test_with_ebay_connected_the_order_must_be_for_this_card(session, connected, approver, card, ebay):
    other = stock_card(session, approver, description="2023 TEST Other")
    ebay.orders = [order_for(other)]
    with pytest.raises(BookkeepingError, match="another card"):
        ebay_orders.sold_by_hand(session, ebay, approver, card, ORDER)


def test_a_card_that_left_and_sold_on_ebay_raises_the_alert_by_hand(session, approver, card):
    by_dm(session, approver, card)
    ebay_orders.sold_by_hand(session, None, approver, card, ORDER)
    row = session.scalars(select(DoubleSale)).one()
    assert row.ebay_order_id == ORDER and row.where_sold == "sold by DM"
    assert card.status == CardStatus.SOLD
