"""Low-value cards that came from a lot, and pulling one card out of the pile. Synthetic data only."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account, sign_in
from sqlalchemy import func, select

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Card, CardStatus, JournalEntry, LowValueMoveKind
from cardlot.services import (
    consignments,
    entry_undo,
    ledger,
    lot_shares,
    low_value_cards,
    periods,
    problems,
    purchases,
    sales,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.lots import lot_figures
from cardlot.services.low_value_cards import BINDER_LOT, Pool
from cardlot.services.purchases import NewCard, Payment

LOT = "TEST collection"
BOUGHT = date(2026, 12, 1)
TODAY = date(2026, 12, 21)
BASE = "/api/inventory/low-value"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def pile(session, approver):
    """1,000 cards for $200, bought and booked, and a lot with one logged card of $80."""
    session.add(
        Card(serial="CL-000001", description="TEST star", cost_cents=8_000, lot=LOT, purchase_date=BOUGHT, sport="Golf")
    )
    return low_value_cards.add_cards(
        session,
        approver,
        move_date=BOUGHT,
        cards=1000,
        cost_cents=20_000,
        payment=Payment(PaymentMethod.BANK),
        post_now=True,
    )


def share_out(session, user, cost_cents=12_000, cards=None, lot=LOT):
    lot_shares.set_share(session, user, lot, cost_cents, cards)


def pull(session, user, cost_cents=500, lot=LOT, title="TEST find", **more):
    return low_value_cards.pull_out(session, user, NewCard(title, cost_cents), move_date=TODAY, lot=lot, **more)


def lot_costs(session):
    return {lot.lot: (lot.cost_cents, lot.low_value_cost_cents, lot.low_value_cards) for lot in lot_figures(session)}


def inventory_gap(session):
    return low_value_cards.compare_with_books(session, TODAY).difference_cents


def entries(session):
    return session.scalar(select(func.count(JournalEntry.id)))


def test_a_share_makes_the_lot_cost_what_was_paid_and_books_nothing(session, approver, pile):
    before = entries(session), low_value_cards.pool(session), inventory_gap(session)
    share_out(session, approver)
    assert lot_costs(session) == {LOT: (20_000, 12_000, None)}
    share_out(session, approver, 10_000, 400, lot="test  COLLECTION")
    assert lot_costs(session) == {LOT: (18_000, 10_000, 400)}
    share_out(session, approver, 0)
    assert lot_costs(session) == {LOT: (8_000, 0, None)}
    assert (entries(session), low_value_cards.pool(session), inventory_gap(session)) == before


def test_grading_and_buying_fees_are_not_part_of_what_the_cards_were_bought_for(session, approver, pile):
    star = session.scalars(select(Card)).one()
    star.purchase_fees_cents = 300
    share_out(session, approver)
    graded = purchases.send_to_grader(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST grading",
        card_ids=[star.id],
        fee_per_card_cents=2_000,
        shipping_and_insurance_cents=500,
        payment=Payment(PaymentMethod.BANK),
        post_now=True,
    )
    (lot,) = lot_figures(session)
    assert (lot.cost_cents, lot.logged_paid_cents, lot.low_value_cost_cents) == (22_800, 8_000, 12_000)
    entry_undo.reverse_entry(session, approver, graded, TODAY)
    (lot,) = lot_figures(session)
    assert (lot.cost_cents, lot.logged_paid_cents) == (20_300, 8_000)


def test_a_lot_with_no_logged_card_still_shows(session, approver, pile):
    share_out(session, approver, 5_000, lot="TEST box")
    assert lot_costs(session) == {LOT: (8_000, 0, None), "TEST box": (5_000, 5_000, None)}


def test_the_shares_cannot_be_more_than_the_pile_cost(session, approver, pile):
    share_out(session, approver)
    with pytest.raises(BookkeepingError, match=r"has \$80.00 that isn't marked"):
        share_out(session, approver, 8_001, lot="TEST box")
    share_out(session, approver, 8_000, lot="TEST box")
    with pytest.raises(BookkeepingError, match=r"has \$120.00"):
        share_out(session, approver, 12_001)
    with pytest.raises(BookkeepingError, match="can't be negative"):
        share_out(session, approver, -1)
    with pytest.raises(BookkeepingError, match="Lower that lot's amount"):
        low_value_cards.undo(session, approver, pile.id, TODAY)
    with pytest.raises(PermissionDenied):
        share_out(session, get_user(session, "test-accountant"), 1)


def test_cards_added_for_a_lot_are_in_its_cost_and_leave_with_undo(session, approver, pile):
    added = low_value_cards.add_cards(
        session, approver, move_date=BOUGHT, cards=600, cost_cents=12_000, lot="test COLLECTION"
    )
    assert lot_costs(session) == {LOT: (20_000, 12_000, 600)}
    assert lot_shares.unclaimed_cost_cents(session) == 20_000
    share_out(session, approver, 15_000, 700)
    assert lot_costs(session) == {LOT: (23_000, 15_000, 700)}
    share_out(session, approver, 12_000, 600)
    card = pull(session, approver)
    with pytest.raises(BookkeepingError, match="Lower that lot's amount"):
        low_value_cards.undo(session, approver, added.id, TODAY)
    low_value_cards.undo(session, approver, card.id, TODAY)
    low_value_cards.undo(session, approver, added.id, TODAY)
    assert lot_costs(session) == {LOT: (8_000, 0, None)}


def test_giving_cards_away_leaves_what_the_lot_cost(session, approver, pile):
    share_out(session, approver)
    low_value_cards.give_away(session, approver, move_date=TODAY, cards=900)
    assert lot_costs(session)[LOT] == (20_000, 12_000, None)


def test_pulling_a_card_out_moves_its_cost_and_undo_puts_it_back(session, approver, pile):
    share_out(session, approver, cards=600)
    before = entries(session)
    move = pull(session, approver, lot="test collection")
    card = move.card
    assert (card.cost_cents, card.lot, card.purchase_date, card.status) == (500, LOT, BOUGHT, CardStatus.HOLD)
    assert low_value_cards.pool(session) == Pool(999, 19_500)
    assert lot_costs(session) == {LOT: (20_000, 11_500, 599)}
    # The card in the lot was never bought in the books here: that is the whole gap, before and after.
    assert inventory_gap(session) == -8_000 and entries(session) == before
    low_value_cards.undo(session, approver, move.id, TODAY)
    assert low_value_cards.pool(session) == Pool(1000, 20_000)
    assert lot_costs(session) == {LOT: (20_000, 12_000, 600)}


def test_a_card_cannot_cost_more_than_is_left(session, approver, pile):
    with pytest.raises(BookkeepingError, match="has no low-value cards"):
        pull(session, approver)
    share_out(session, approver, 1_000, 1)
    with pytest.raises(BookkeepingError, match=r"Only \$10.00 is left"):
        pull(session, approver, 1_001)
    pull(session, approver, 900)
    with pytest.raises(BookkeepingError, match="Only 0 low-value cards"):
        pull(session, approver, 50)
    with pytest.raises(BookkeepingError, match=r"Only \$190.00 of the pile"):
        pull(session, approver, 19_001, lot="")
    loose = pull(session, approver, 19_000, lot="", bought_on=BOUGHT)
    assert (loose.card.lot, loose.card.purchase_date) == ("", BOUGHT)
    assert lot_shares.unclaimed_cost_cents(session) == 0


def test_the_last_card_takes_the_cost_that_is_left(session, approver):
    low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=1, cost_cents=300)
    with pytest.raises(BookkeepingError, match=r"takes the \$3.00"):
        pull(session, approver, 200, lot="")
    pull(session, approver, 300, lot="")
    assert low_value_cards.pool(session) == Pool(0, 0)


def test_a_lot_with_mixed_dates_gives_the_card_no_date(session, approver, pile):
    session.add(Card(serial="CL-000009", description="TEST", lot=LOT, purchase_date=TODAY))
    share_out(session, approver)
    assert pull(session, approver, bought_on=TODAY).card.purchase_date is None


def test_a_binder_from_one_lot_belongs_to_it(session, approver, pile):
    share_out(session, approver)
    binder = low_value_cards.make_binder(
        session, approver, move_date=TODAY, cards=100, description="TEST binder", lot=LOT
    )
    assert (binder.card.lot, binder.card.purchase_date, binder.kind) == (LOT, BOUGHT, LowValueMoveKind.BINDER)
    assert lot_costs(session) == {LOT: (20_000, 10_000, None)}
    mixed = low_value_cards.make_binder(session, approver, move_date=TODAY, cards=100, description="TEST mixed")
    assert mixed.card.lot == BINDER_LOT and lot_costs(session)[LOT] == (20_000, 10_000, None)


def test_a_card_that_was_sold_stays_logged_when_the_sale_is_undone(session, approver, pile):
    share_out(session, approver)
    move = pull(session, approver)
    sale = sales.record_direct_sale(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST sale",
        cards=[sales.SoldCard(move.card.id, 1_000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
    )
    with pytest.raises(BookkeepingError, match="can't go back in the pile"):
        low_value_cards.undo(session, approver, move.id, TODAY)
    problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=TODAY)
    assert (move.card.status, move.card.cost_cents) == (CardStatus.HOLD, 500)
    assert lot_costs(session)[LOT] == (20_000, 11_500, None)


def test_a_card_that_was_on_consignment_keeps_its_history(session, approver, pile):
    share_out(session, approver)
    move = pull(session, approver)
    deal, _listed = consignments.hand_over(
        session,
        approver,
        seller="TEST Shop",
        reach="",
        start_date=TODAY,
        terms=consignments.Terms(due_date=None, fee_basis_points=2000, fee_per_card_cents=None),
        cards=[consignments.CardHandedOver(move.card.id)],
    )
    consignments.give_back(session, approver, deal, [move.card.id], TODAY)
    with pytest.raises(BookkeepingError, match="can't go back in the pile"):
        low_value_cards.undo(session, approver, move.id, TODAY)


def test_month_end_still_matches(session, approver):
    low_value_cards.add_cards(
        session,
        approver,
        move_date=BOUGHT,
        cards=10,
        cost_cents=1_000,
        payment=Payment(PaymentMethod.BANK),
        post_now=True,
    )
    share_out(session, approver, 600)
    pull(session, approver, 300)
    checks = {check.key: check for check in periods.close_checks(session, "2026-12")}
    assert checks["inventory_matches"].ok


def test_logging_and_selling_in_one_go(client):
    headers = sign_in(client, "test-approver")
    bought = {"move_date": "2026-12-01", "cards": 100, "cost_cents": 5_000, "payment": {"method": "bank"}}
    assert client.post(f"{BASE}/add", json=bought | {"post_now": True}, headers=headers).status_code == 201
    share = {"lot": LOT, "cost_cents": 2_000, "cards": 40}
    assert client.put(f"{BASE}/lots", json=share, headers=headers).json() == {"saved": True}
    assert client.get(BASE, headers=headers).json()["no_lot_cents"] == 3_000

    body = {
        "move_date": "2026-12-21",
        "lot": LOT,
        "card": {"description": "TEST find", "price_cents": 50, "sport": "Golf", "player": "TEST Player"},
        "sale": {
            "price_cents": 500,
            "payment_method": "venmo",
            "buyer_state": "MI",
            "reference": "Sale to TEST buyer",
            "post_now": True,
        },
    }
    refused = body | {"sale": body["sale"] | {"price_cents": 500, "payment_method": "partner_personal"}}
    assert client.post(f"{BASE}/cards", json=refused, headers=headers).status_code == 400
    assert client.get(BASE, headers=headers).json()["cards"] == 100  # no card was left behind

    made = client.post(f"{BASE}/cards", json=body, headers=headers)
    assert made.status_code == 201, made.text
    assert made.json()["move"]["kind"] == "card" and made.json()["move"]["lot"] == LOT
    with client.app.state.session_factory() as session:
        entry = session.scalars(select(JournalEntry).order_by(JournalEntry.id.desc())).first()
        assert lines_by_account(entry) == {"4000": -500, "5000": 50, "1290": -50, "2230": -30, "Venmo": 530}
        card = session.get(Card, made.json()["card_id"])
        assert (card.status, card.player, card.sport) == (CardStatus.SOLD, "TEST Player", "Golf")
        assert low_value_cards.compare_with_books(session, TODAY).difference_cents == 0
    (lot,) = client.get("/api/performance/lots", headers=headers).json()
    assert (lot["cost_cents"], lot["received_cents"], lot["low_value_cards"]) == (2_000, 500, 39)


def test_emptying_the_inventory_puts_the_cost_back_in_the_lot(session, approver, pile):
    share_out(session, approver, cards=600)
    move = pull(session, approver)
    session.delete(move.card)  # the database takes the move with it
    session.flush()
    session.expire_all()
    assert lot_costs(session)[LOT] == (20_000, 12_000, 600)


def test_reversing_the_purchase_is_refused_while_a_lot_needs_it(session, approver, pile):
    share_out(session, approver, 20_000)
    ledger.reverse_entry(session, approver, pile.entry, TODAY)
    with pytest.raises(BookkeepingError, match="Lower that lot's amount"):
        low_value_cards.require_possible_pool(session)
