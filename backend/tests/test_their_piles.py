"""Someone else's cards kept by count (#481): never our stock, and what we owe their owner always adds up to 2240.
Made-up data only, with the figures worked out by hand."""

from datetime import date

import pytest
from conftest import account_id, get_user, sign_in
from sqlalchemy import func, select

from cardlot.errors import BookkeepingError
from cardlot.models import EntryStatus, JournalEntry, JournalLine, SalePileItem
from cardlot.services import (
    card_shows,
    consignments,
    entry_undo,
    features,
    low_value_cards,
    named_piles,
    pile_sales,
    problems,
    sale_changes,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.consignments import IN, NewPile, Terms
from cardlot.services.inventory_summary import inventory_summary
from cardlot.services.pile_sales import PileCards
from cardlot.services.problems import PileRefund
from cardlot.services.stock_on_date import stock_on

DAY, LATER = date(2026, 12, 10), date(2026, 12, 15)
THIRTY_PERCENT = Terms(due_date=date(2027, 2, 1), fee_basis_points=3000, fee_per_card_cents=None)
A_QUARTER_EACH = Terms(due_date=None, fee_basis_points=None, fee_per_card_cents=25)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def take_in(session, user, terms=THIRTY_PERCENT, name="TEST their box"):
    deal = consignments.take_in(
        session,
        user,
        owner="TEST Owner",
        reach="",
        start_date=DAY,
        terms=terms,
        cards=[],
        piles=[NewPile(name, 200, asking_price_cents=50)],
    )
    return deal.piles[0]


@pytest.fixture
def pile(session, approver):
    return take_in(session, approver)


def sell(session, user, pile, count, price_cents):
    return pile_sales.record_direct_sale(
        session,
        user,
        entry_date=DAY,
        reference="TEST sale",
        cards=[],
        from_pile=[PileCards(count, price_cents, pile_id=pile.id)],
        payment_method=PaymentMethod.ZELLE,
        buyer_state="OH",
        post_now=True,
    )


def refund(session, user, sale, amount_cents, cards_back):
    refunds = [PileRefund(sale.pile_items[0].id, amount_cents, cards_back)]
    return problems.refund_sale(
        session, user, sale_id=sale.id, entry_date=LATER, refunds=[], pile_refunds=refunds, post_now=True
    )


def booked(session, code):
    """What the posted entries left on an account: credits less debits."""
    net = select(func.coalesce(func.sum(JournalLine.credit_cents - JournalLine.debit_cents), 0)).join(JournalEntry)
    return session.scalar(
        net.where(JournalLine.account_id == account_id(session, code), JournalEntry.status == EntryStatus.POSTED)
    )


def owed(session):
    """What we owe the owner. The page and the books must say the same."""
    cents = consignments.balances(session, IN).get(session.query(consignments.Contact).one().id, 0)
    assert cents == booked(session, "2240")
    return cents


def left(session, pile):
    return low_value_cards.pool(session, pile_id=pile.id).cards


def test_a_sale_owes_the_owner_their_part_and_only_our_fee_is_income(session, approver, pile):
    sell(session, approver, pile, 20, 1001)
    # 30% of $10.01 is $3.003, so we keep $3.00.
    assert (owed(session), booked(session, "4010")) == (701, 300)
    assert (booked(session, "4000"), booked(session, "5000"), booked(session, "1290")) == (0, 0, 0)
    assert left(session, pile) == 180


def test_a_fee_per_card_counts_every_card_and_never_passes_the_price(session, approver):
    pile = take_in(session, approver, A_QUARTER_EACH)
    sell(session, approver, pile, 10, 400)
    assert (owed(session), booked(session, "4010")) == (150, 250)
    sell(session, approver, pile, 10, 200)
    assert (owed(session), booked(session, "4010")) == (150, 450)


def test_a_refund_takes_a_share_from_the_owner_and_cards_that_stay_away_are_our_loss(session, approver, pile):
    sale = sell(session, approver, pile, 20, 1001)
    refund(session, approver, sale, 400, 8)
    # $4.00 of $10.01 is $2.80 of the owner's $7.01.
    assert (owed(session), booked(session, "4010"), left(session, pile)) == (421, 180, 188)
    # All the money is back, but 8 of the 20 cards aren't: the owner still gets 8/20 of $7.01.
    refund(session, approver, sale, 601, 4)
    assert (owed(session), booked(session, "4010"), booked(session, "5000")) == (280, 0, -280)
    # They come in after all.
    refund(session, approver, sale, 0, 8)
    assert (owed(session), booked(session, "5000"), left(session, pile)) == (0, 0, 200)


def test_cards_without_their_money_have_to_wait_for_it(session, approver, pile):
    sale = sell(session, approver, pile, 20, 1000)
    with pytest.raises(BookkeepingError, match="with the money"):
        refund(session, approver, sale, 0, 8)


def test_cards_can_come_back_days_after_a_part_of_the_money_did(session, approver, pile):
    """Nothing is booked for them, and once the rest is refunded, the owner is owed only for what stayed away."""
    sale = sell(session, approver, pile, 20, 1000)
    refund(session, approver, sale, 400, 0)
    before = (owed(session), booked(session, "4010"))
    assert refund(session, approver, sale, 0, 8) is None
    assert (owed(session), booked(session, "4010")) == before == (420, 180)
    assert left(session, pile) == 188
    back = [(change.day, change.cards_back) for change in sale_changes.sale_changes(session) if change.cards_back]
    assert back == [(LATER, 8)]
    # The other 12 never come back: 12/20 of the owner's $7.00.
    refund(session, approver, sale, 600, 0)
    assert (owed(session), booked(session, "4010"), booked(session, "5000")) == (420, 0, -420)
    changes = [change for change in sale_changes.sale_changes(session) if change.item]
    assert (sum(each.cards_back for each in changes), sum(each.refunded_cents for each in changes)) == (8, 1000)


def test_a_cancelled_or_undone_sale_owes_nothing(session, approver, pile):
    sale = sell(session, approver, pile, 20, 1000)
    problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=LATER, post_now=True)
    assert (owed(session), left(session, pile)) == (0, 200)
    sale = sell(session, approver, pile, 30, 1000)
    entry_undo.reverse_entry(session, approver, session.get(JournalEntry, sale.entry_id), LATER)
    assert (owed(session), booked(session, "4010"), left(session, pile)) == (0, 0, 200)


def test_changing_the_deal_later_leaves_what_was_sold(session, approver, pile):
    sale = sell(session, approver, pile, 10, 1000)
    consignments.change(session, approver, pile.consignment, reach="", terms=A_QUARTER_EACH)
    refund(session, approver, sale, 500, 5)
    assert (owed(session), booked(session, "4010")) == (350, 150)


def test_lost_cards_are_owed_until_undone_and_cards_can_go_back(session, approver, pile):
    lost = low_value_cards.write_off(
        session, approver, move_date=LATER, cards=5, note="TEST water", pile_id=pile.id, owed_cents=300, post_now=True
    )
    assert (owed(session), booked(session, "5000"), left(session, pile)) == (300, -300, 195)
    low_value_cards.give_back(session, approver, move_date=LATER, cards=95, pile_id=pile.id)
    so_far = consignments.pile_so_far(session, pile)
    assert (so_far.left, so_far.lost, so_far.lost_owed_cents, so_far.given_back) == (100, 5, 300, 95)
    low_value_cards.undo(session, approver, lost.id, LATER)
    assert (owed(session), left(session, pile)) == (0, 105)
    with pytest.raises(BookkeepingError, match="Only 105"):
        low_value_cards.give_back(session, approver, move_date=LATER, cards=106, pile_id=pile.id)


def test_their_cards_never_count_as_our_stock(session, approver, pile):
    low_value_cards.add_cards(session, approver, move_date=DAY, cards=10, cost_cents=100)
    assert inventory_summary(session, LATER).low_value == low_value_cards.Pool(10, 100)
    assert stock_on(session, LATER).pile == low_value_cards.Pool(10, 100)
    open_in = {each.key: each.still_open for each in features.all_features(session)}
    assert open_in["consignment"] == ["200 cards are on consignment"]
    assert open_in["low_value"] == ["210 low-value cards are left"]
    assert consignments.late(session, date(2027, 2, 2)) == 1


def test_what_only_works_with_our_own_cards_is_refused(session, approver, pile):
    out = {"move_date": LATER, "cards": 1, "pile_id": pile.id}
    with pytest.raises(BookkeepingError, match="belong to TEST Owner"):
        low_value_cards.give_away(session, approver, **out)
    with pytest.raises(BookkeepingError, match="belong to TEST Owner"):
        low_value_cards.make_binder(session, approver, description="TEST binder", **out)
    with pytest.raises(BookkeepingError, match="no cost"):
        low_value_cards.add_cards(session, approver, cost_cents=1, **out)
    with pytest.raises(BookkeepingError, match="Mark them lost"):
        low_value_cards.recount(session, approver, count_date=LATER, counted=199, are_gone=True, pile_id=pile.id)
    ours = named_piles.save_pile(session, approver, "TEST ours", None)
    low_value_cards.add_cards(session, approver, move_date=DAY, cards=10, cost_cents=100, pile_id=ours.id)
    with pytest.raises(BookkeepingError, match="are ours"):
        low_value_cards.give_back(session, approver, move_date=LATER, cards=1, pile_id=ours.id)
    with pytest.raises(BookkeepingError, match="are ours"):
        low_value_cards.write_off(
            session, approver, move_date=LATER, cards=1, note="TEST", pile_id=ours.id, owed_cents=100
        )


def test_the_pages_show_whose_pile_it_is_and_what_became_of_it(client):
    headers = sign_in(client, "test-approver")
    body = {
        "name": "TEST Owner",
        "start_date": "2026-12-10",
        "fee_basis_points": 3000,
        "piles": [{"name": "TEST their box", "cards": 200, "asking_price_cents": 50}],
    }
    nothing = client.post("/api/consignments/in", json=body | {"piles": []}, headers=headers)
    assert nothing.status_code == 400
    made = client.post("/api/consignments/in", json=body, headers=headers)
    assert made.status_code == 201, made.text
    [pile] = made.json()["consignment"]["piles"]
    assert (pile["left"], pile["sold"]) == (200, 0)
    back = {"pile_id": pile["id"], "move_date": "2026-12-15", "cards": 50}
    assert client.post("/api/inventory/low-value/back", json=back, headers=headers).status_code == 201
    [deal] = client.get("/api/consignments", headers=headers).json()["consignments"]
    assert (deal["piles"][0]["left"], deal["piles"][0]["given_back"]) == (150, 50)
    [named] = client.get("/api/inventory/low-value", headers=headers).json()["piles"]
    assert (named["consignment"]["name"], named["cards"]) == ("TEST Owner", 150)


def test_their_cards_sell_at_a_card_show(session, approver, pile):
    """$10.00 for 20 of theirs: 30% of the price without tax is ours, and the rest is owed to their owner."""
    show = card_shows.open_show(
        session, approver, client_id="test-show-1", name="TEST show", show_date=DAY, start_cash_cents=0
    )
    theirs = card_shows.CardToSell(None, count=20, pile_id=pile.id)
    ours = card_shows.CardToSell(None, count=1)

    def sell_at_show(cards, total_cents):
        new = card_shows.NewSale("test-sale-1", PaymentMethod.SHOW_CASH, total_cents, cards)
        card_shows.sell(session, approver, show, new)

    with pytest.raises(BookkeepingError, match="the cards from TEST their box"):
        sell_at_show([theirs, ours], 1000)
    sell_at_show([theirs], 1000)
    [sold] = show.sales
    [item] = session.scalars(select(SalePileItem))
    price = sold.lines[0].price_cents
    assert low_value_cards.pool(session, pile_id=pile.id).cards == 180
    owed = -sum(
        line.debit_cents - line.credit_cents
        for line in sold.entry.lines
        if line.account_id == account_id(session, "2240")
    )
    assert owed == price - round(price * 0.3) and item.cost_cents == 0
