"""Splitting, joining and renaming lots, and what a lot's page says about it. Synthetic data only."""

from datetime import date

import pytest
from conftest import get_user, sign_in

from cardlot.errors import BookkeepingError, NotFound, PermissionDenied
from cardlot.models import CardStatus
from cardlot.services import lot_changes, lot_shares, low_value_cards, pile_sales, purchases, sales
from cardlot.services.accounts import PaymentMethod
from cardlot.services.lots import lot_figures
from cardlot.services.purchases import NewCard

LOT = "TEST collection"
NEW = "TEST vintage"
BOUGHT = date(2026, 12, 1)
TODAY = date(2026, 12, 21)
BASE = "/api/inventory/lots"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def buy(session, user, *costs, lot=LOT, day=BOUGHT):
    return purchases.record_purchase(
        session,
        user,
        entry_date=day,
        reference="TEST lot",
        cards=[NewCard("TEST card", cost) for cost in costs],
        cards_total_cents=sum(costs),
        payment=purchases.Payment(PaymentMethod.BANK),
        lot=lot,
        post_now=True,
    ).cards


@pytest.fixture
def cards(session, approver):
    """A lot bought for $1,000: three logged cards for $410 and the rest in the pile."""
    bought = buy(session, approver, 20_000, 15_000, 6_000)
    low_value_cards.add_cards(
        session,
        approver,
        move_date=BOUGHT,
        cards=5_000,
        cost_cents=59_000,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    )
    lot_shares.set_share(session, approver, LOT, 59_000, 4_000)
    return bought


def figures(session):
    return {lot.lot: lot for lot in lot_figures(session)}


def costs(session):
    return {lot.lot: (lot.cost_cents, lot.low_value_cost_cents, lot.low_value_cards) for lot in lot_figures(session)}


def split(session, user, cards=(), cents=0, count=None, new_lot=NEW, lot=LOT):
    return lot_changes.split_lot(
        session,
        user,
        lot=lot,
        new_lot=new_lot,
        card_ids=[card.id for card in cards],
        low_value_cost_cents=cents,
        low_value_cards=count,
    )


def inventory_gap(session):
    return low_value_cards.compare_with_books(session, TODAY).difference_cents


def test_a_split_moves_cost_and_undo_brings_it_back(session, approver, cards):
    before = costs(session)
    change = split(session, approver, cards[:1], 9_000, 1_000)
    assert costs(session) == {LOT: (71_000, 50_000, 3_000), NEW: (29_000, 9_000, 1_000)}
    new = figures(session)[NEW]
    assert (new.part_of, new.part_of_bought_cents, new.bought_on) == (LOT, 100_000, BOUGHT)
    assert inventory_gap(session) == 0
    lot_changes.undo_change(session, approver, change.id)
    assert costs(session) == before
    with pytest.raises(NotFound):
        lot_changes.undo_change(session, approver, change.id)


def test_sold_cards_take_what_they_brought_in_along(session, approver, cards):
    sales.record_direct_sale(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST sale",
        cards=[sales.SoldCard(cards[0].id, 30_000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
    )
    split(session, approver, cards[:1])
    lots = figures(session)
    assert (lots[LOT].received_cents, lots[NEW].received_cents) == (0, 30_000)
    assert (lots[NEW].cost_cents, lots[NEW].paid_back_on) == (20_000, TODAY)


@pytest.mark.parametrize(
    ("chosen", "cents", "count", "name", "message"),
    [
        (0, 0, None, NEW, "Choose the cards"),
        (1, 59_001, 100, NEW, "in low-value cards"),
        (1, 9_000, None, NEW, "Say how many go"),
        (1, 9_000, 4_001, NEW, "Only 4,000"),
        (1, 0, 5, NEW, "or neither"),
        (3, 59_000, 4_000, NEW, "whole lot"),
        (1, 0, None, " test  COLLECTION ", "already"),
        (1, 0, None, " ", "a name"),
    ],
)
def test_a_split_that_does_not_add_up_is_refused(session, approver, cards, chosen, cents, count, name, message):
    with pytest.raises(BookkeepingError, match=message):
        split(session, approver, cards[:chosen], cents, count, name)


def test_a_card_of_another_lot_cant_go_along(session, approver, cards):
    other = buy(session, approver, 500, lot="TEST other")
    with pytest.raises(BookkeepingError, match="not in"):
        split(session, approver, other)


def test_joining_adds_up_and_undo_takes_apart(session, approver, cards):
    buy(session, approver, 700, lot="TEST same day")
    lot_shares.set_share(session, approver, LOT, 50_000, 4_000)
    lot_shares.set_share(session, approver, "TEST same day", 2_000)
    before = costs(session)
    change = lot_changes.join_lots(session, approver, lot="TEST same day", into=LOT)
    assert costs(session) == {LOT: (93_700, 52_000, None)}
    lot_changes.undo_change(session, approver, change.id)
    assert costs(session) == before


def test_lots_bought_on_different_days_stay_apart(session, approver, cards):
    buy(session, approver, 700, lot="TEST later", day=TODAY)
    with pytest.raises(BookkeepingError, match="different days"):
        lot_changes.join_lots(session, approver, lot="TEST later", into=LOT)


def test_renaming_takes_the_low_value_cards_and_what_was_pulled_out_along(session, approver, cards):
    low_value_cards.pull_out(session, approver, NewCard("TEST find", 500), move_date=TODAY, lot=LOT)
    split(session, approver, cards[:1])
    change = lot_changes.rename_lot(session, approver, lot=LOT, new_name="TEST renamed")
    assert costs(session) == {"TEST renamed": (80_000, 58_500, 3_999), NEW: (20_000, 0, None)}
    assert figures(session)[NEW].part_of == "TEST renamed"
    with pytest.raises(BookkeepingError, match="already"):
        lot_changes.rename_lot(session, approver, lot=NEW, new_name="test RENAMED")
    lot_changes.undo_change(session, approver, change.id)
    assert costs(session)[LOT] == (80_000, 58_500, 3_999)


def test_a_new_spelling_is_a_rename_too(session, approver, cards):
    change = lot_changes.rename_lot(session, approver, lot=LOT, new_name="Test Collection")
    assert costs(session) == {"Test Collection": (100_000, 59_000, 4_000)}
    lot_changes.undo_change(session, approver, change.id)
    assert costs(session) == {LOT: (100_000, 59_000, 4_000)}


def test_a_lot_with_only_low_value_cards_can_be_split_and_joined_with_its_origin(session, approver, cards):
    split(session, approver, cents=20_000, count=1_000)
    split(session, approver, cents=5_000, count=100, lot=NEW, new_lot="TEST third")
    assert costs(session)["TEST third"] == (5_000, 5_000, 100)
    lot_changes.join_lots(session, approver, lot="TEST third", into=NEW)
    lot_changes.join_lots(session, approver, lot=NEW, into=LOT)
    assert costs(session) == {LOT: (100_000, 59_000, 4_000)}
    assert figures(session)[LOT].part_of is None


def test_undo_goes_newest_first_and_stops_when_the_amounts_changed(session, approver, cards):
    first = split(session, approver, cards[:1], 9_000, 1_000)
    second = lot_changes.rename_lot(session, approver, lot=NEW, new_name="TEST old")
    with pytest.raises(BookkeepingError, match="again since"):
        lot_changes.undo_change(session, approver, first.id)
    lot_changes.undo_change(session, approver, second.id)
    lot_shares.set_share(session, approver, NEW, 8_000, 900)
    with pytest.raises(BookkeepingError, match="changed since"):
        lot_changes.undo_change(session, approver, first.id)


def test_undo_stops_when_a_low_value_card_was_logged_from_the_new_lot(session, approver, cards):
    change = split(session, approver, cards[:1], 9_000, 1_000)
    low_value_cards.pull_out(session, approver, NewCard("TEST find", 500), move_date=TODAY, lot=NEW)
    with pytest.raises(BookkeepingError, match="logged"):
        lot_changes.undo_change(session, approver, change.id)


def test_moving_a_card_by_hand_takes_only_its_cost_along(session, approver, cards):
    buy(session, approver, 700, lot="TEST same day")
    pulled = low_value_cards.pull_out(session, approver, NewCard("TEST find", 500), move_date=TODAY, lot=LOT).card
    pulled.lot = "TEST same day"
    session.flush()
    assert costs(session) == {LOT: (99_500, 58_500, 3_999), "TEST same day": (1_200, 0, None)}


def test_grading_is_apart_from_what_the_lot_was_bought_for(session, approver, cards):
    """One card still at the grader, one back and one sold."""
    purchases.send_to_grader(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST grading",
        card_ids=[card.id for card in cards],
        fee_per_card_cents=2_000,
        shipping_and_insurance_cents=0,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    )
    cards[1].status = cards[2].status = CardStatus.HOLD
    sales.record_direct_sale(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST sale",
        cards=[sales.SoldCard(cards[2].id, 9_000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
    )
    lot = figures(session)[LOT]
    assert (lot.logged_paid_cents + lot.low_value_cost_cents, lot.grading_cents, lot.cost_cents) == (
        100_000,
        6_000,
        106_000,
    )


def test_low_value_cards_are_worth_what_others_sold_for(session, approver, cards):
    assert figures(session)[LOT].low_value_worth_cents == 59_000  # nothing sold yet: their cost
    pile_sales.record_direct_sale(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST sale",
        cards=[],
        from_pile=[pile_sales.PileCards(10, 200)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
    )
    assert figures(session)[LOT].low_value_worth_cents == 80_000


def test_a_reader_changes_nothing(session, cards):
    reader = get_user(session, "test-accountant")
    with pytest.raises(PermissionDenied):
        split(session, reader, cards[:1])


def test_through_the_api(client):
    headers = sign_in(client, "test-approver")
    body = {
        "entry_date": "2026-12-01",
        "reference": "TEST lot",
        "cards": [{"description": f"TEST {n}", "price_cents": 1000} for n in range(3)],
        "cards_total_cents": 3000,
        "payment": {"method": "bank"},
        "lot": LOT,
        "post_now": True,
    }
    bought = client.post("/api/bookkeeping/events/purchase", json=body, headers=headers)
    assert bought.status_code == 200, bought.text
    card_id = client.get("/api/inventory/cards", headers=headers).json()[0]["id"]
    made = client.post(f"{BASE}/split", json={"lot": LOT, "new_lot": NEW, "card_ids": [card_id]}, headers=headers)
    assert made.status_code == 201, made.text
    client.post(f"{BASE}/rename", json={"lot": NEW, "new_name": "TEST old"}, headers=headers)
    joined = client.post(f"{BASE}/join", json={"lot": "TEST old", "into": LOT}, headers=headers)
    assert joined.status_code == 201, joined.text
    assert [lot["lot"] for lot in client.get("/api/performance/lots", headers=headers).json()] == [LOT]
    changes = client.get(f"{BASE}/changes", headers=headers).json()
    assert [change["kind"] for change in changes] == ["join", "rename", "split"]
    assert client.delete(f"{BASE}/changes/{changes[0]['id']}", headers=headers).json() == {"undone": True}
