"""Consignment both ways (#294): someone else's cards never touch our figures, and what is owed always adds up."""

from datetime import date

import pytest
from conftest import account_id, get_user, lines_by_account, sign_in
from sqlalchemy import func, select
from test_ebay_payouts import payout_file

from cardlot.errors import BookkeepingError
from cardlot.models import CardStatus, Channel, JournalLine, SaleItem, SaleItemOutcome
from cardlot.services import (
    card_shows,
    consignments,
    ebay_payouts,
    entry_undo,
    problems,
    purchases,
    sales,
    whatnot,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.completed_sales import completed_sales
from cardlot.services.consignments import IN, OUT, CardHandedOver, NewConsignedCard, Terms
from cardlot.services.inventory_summary import inventory_summary
from cardlot.services.lots import lot_figures
from cardlot.services.sale_changes import SalesOnDay, sale_changes
from cardlot.services.year_end import _unsold_inventory

DAY = date(2026, 12, 10)
LATER = date(2026, 12, 15)
TWENTY_PERCENT = Terms(due_date=date(2027, 2, 1), fee_basis_points=2000, fee_per_card_cents=None)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def ours(session, approver):
    """Two cards of our own, $30 each."""
    cards = [purchases.NewCard("TEST ours A", 3000), purchases.NewCard("TEST ours B", 3000)]
    return purchases.record_purchase(
        session,
        approver,
        entry_date=date(2026, 11, 1),
        reference="TEST stock",
        cards=cards,
        cards_total_cents=6000,
        payment=purchases.Payment(PaymentMethod.BANK),
        lot="TEST lot",
        post_now=True,
    ).cards


@pytest.fixture
def theirs(session, approver):
    """Two cards of TEST Owner, for a 20% fee."""
    return take_in(session, approver)


def take_in(session, user, terms=TWENTY_PERCENT, count=2):
    cards = [NewConsignedCard(f"TEST theirs {number}", 5000) for number in range(count)]
    return consignments.take_in(
        session, user, owner="TEST Owner", reach="TEST-555", start_date=DAY, terms=terms, cards=cards
    )


def hand_over(session, user, cards, terms=TWENTY_PERCENT):
    picked = [CardHandedOver(card.id) for card in cards]
    deal, _listed = consignments.hand_over(
        session, user, seller="TEST Shop", reach="", start_date=DAY, terms=terms, cards=picked
    )
    return deal


def sell(session, user, card, price=10000, state="MI"):
    return sales.record_direct_sale(
        session,
        user,
        entry_date=LATER,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, price)],
        payment_method=PaymentMethod.VENMO,
        buyer_state=state,
        post_now=True,
    )


def owed(session, direction=IN):
    return sum(consignments.balances(session, direction).values())


def in_books(session, code):
    """Debits less credits on an account, drafts included."""
    total = func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0)
    return session.scalar(select(total).where(JournalLine.account_id == account_id(session, code)))


def entry_of(session, sale):
    return session.get(entry_undo.JournalEntry, sale.entry_id)


# Someone else's cards


def test_their_cards_change_no_figure_of_ours(session, approver, ours):
    before, lots = inventory_summary(session, LATER), lot_figures(session)
    deal = take_in(session, approver)
    deal.cards[0].card.lot = "TEST lot"
    after = inventory_summary(session, LATER)
    for figure in ("cards_in_stock", "cost_in_stock_cents", "stock_by_age", "stock_by_sport", "sell_through_percent"):
        assert getattr(after, figure) == getattr(before, figure)
    assert lot_figures(session) == lots
    assert "TEST theirs 0" not in str(_unsold_inventory(session, date(2026, 12, 31)))
    assert [row.card.cost_cents for row in deal.cards] == [0, 0]


def test_a_sale_of_theirs_books_only_our_fee_as_income_and_tax_on_the_whole_price(session, approver, theirs):
    sale = sell(session, approver, theirs.cards[0].card)
    assert lines_by_account(entry_of(session, sale)) == {"Venmo": 10600, "2240": -8000, "4010": -2000, "2230": -600}
    assert owed(session) == 8000 == -in_books(session, "2240")
    [sold] = completed_sales(session, DAY, LATER)
    assert (sold.price_cents, sold.net_cents, sold.profit_cents, sold.days_to_sell) == (2000, 2000, 2000, None)
    assert inventory_summary(session, LATER).sell_through_percent is None


def test_a_new_fee_leaves_the_cards_already_sold_alone(session, approver, theirs):
    sell(session, approver, theirs.cards[0].card)
    five_dollars = Terms(due_date=None, fee_basis_points=None, fee_per_card_cents=500)
    consignments.change(session, approver, theirs, reach="", terms=five_dollars)
    sell(session, approver, theirs.cards[1].card)
    assert owed(session) == 8000 + 9500


def test_the_fee_is_never_more_than_the_price(session, approver):
    deal = take_in(session, approver, Terms(None, None, 500))
    sell(session, approver, deal.cards[0].card, price=300)
    assert owed(session) == 0


def test_paying_the_owner_clears_what_we_owe(session, approver, theirs):
    sell(session, approver, theirs.cards[0].card)
    paid = {"contact_id": theirs.contact_id, "direction": IN, "payment_method": PaymentMethod.BANK, "paid_date": LATER}
    with pytest.raises(BookkeepingError, match=r"\$80.00"):
        consignments.pay(session, approver, amount_cents=8001, **paid)
    payment = consignments.pay(session, approver, amount_cents=8000, post_now=True, **paid)
    assert lines_by_account(payment.entry) == {"2240": 8000, "JLJCARDLOT LLC": -8000}
    assert owed(session) == 0 == in_books(session, "2240")
    entry_undo.reverse_entry(session, approver, payment.entry, LATER)
    assert owed(session) == 8000 == -in_books(session, "2240")


def test_an_owner_who_was_paid_before_a_refund_pays_it_back(session, approver, theirs):
    sale = sell(session, approver, theirs.cards[0].card)
    paid = {"contact_id": theirs.contact_id, "direction": IN, "payment_method": PaymentMethod.BANK, "paid_date": LATER}
    with pytest.raises(BookkeepingError, match=r"\$0.00"):
        consignments.pay(session, approver, amount_cents=8000, is_back=True, **paid)  # nothing to pay back yet
    consignments.pay(session, approver, amount_cents=8000, post_now=True, **paid)
    refunds = [problems.ItemRefund(sale.items[0].id, 10000)]
    problems.refund_sale(session, approver, sale_id=sale.id, entry_date=LATER, refunds=refunds, post_now=True)
    assert owed(session) == -8000
    with pytest.raises(BookkeepingError, match=r"\$80.00"):
        consignments.pay(session, approver, amount_cents=8001, is_back=True, **paid)
    back = consignments.pay(session, approver, amount_cents=8000, is_back=True, post_now=True, **paid)
    assert lines_by_account(back.entry) == {"JLJCARDLOT LLC": 8000, "2240": -8000}
    assert owed(session) == 0 == in_books(session, "2240")
    entry_undo.reverse_entry(session, approver, back.entry, LATER)
    assert owed(session) == -8000 == -in_books(session, "2240")


@pytest.mark.parametrize("is_theirs", [True, False])
def test_a_card_that_comes_back_without_an_entry_was_still_sold_the_day_before(
    session, approver, ours, theirs, is_theirs
):
    """Its money went back earlier, in an entry of its own."""
    card = theirs.cards[0].card if is_theirs else ours[0]
    if not is_theirs:
        card.cost_cents = 0  # as for a card that came free with others
    sale = sell(session, approver, card)
    [item] = sale.items
    refunds = [problems.ItemRefund(item.id, item.price_cents)]
    problems.refund_sale(session, approver, sale_id=sale.id, entry_date=LATER, refunds=refunds, post_now=True)
    back = date(2027, 1, 8)
    entry = problems.return_received(session, approver, sale_item_id=item.id, condition_ok=True, entry_date=back)
    assert entry is None
    changes = sale_changes(session)
    assert [(each.day, each.refunded_cents, each.cards_back) for each in changes] == [(LATER, 10000, 0), (back, 0, 1)]
    assert SalesOnDay(changes, date(2026, 12, 31)).outcome(item) == SaleItemOutcome.SOLD
    assert SalesOnDay(changes, back).outcome(item) == SaleItemOutcome.RETURNED


def test_refunds_come_off_both_parts_and_a_card_that_never_came_back_is_still_owed(session, approver, theirs):
    sale = sell(session, approver, theirs.cards[0].card)
    [item] = sale.items

    def refund(cents):
        problems.refund_sale(
            session, approver, sale_id=sale.id, entry_date=LATER, refunds=[problems.ItemRefund(item.id, cents)]
        )

    refund(3333)
    assert owed(session) == -in_books(session, "2240")
    refund(6667)
    assert owed(session) == 0 == in_books(session, "2240") == in_books(session, "4010")
    problems.return_received(session, approver, sale_item_id=item.id, condition_ok=False, entry_date=LATER)
    assert owed(session) == 8000 == -in_books(session, "2240") == in_books(session, "5000")


def test_a_returned_card_of_theirs_can_be_sold_again(session, approver, theirs):
    card = theirs.cards[0].card
    sale = sell(session, approver, card)
    refunds = [problems.ItemRefund(sale.items[0].id, 10000)]
    problems.refund_sale(session, approver, sale_id=sale.id, entry_date=LATER, refunds=refunds)
    done = problems.return_received(
        session, approver, sale_item_id=sale.items[0].id, condition_ok=True, entry_date=LATER
    )
    assert done is None and card.status == CardStatus.HOLD
    sell(session, approver, card, price=5000)
    assert owed(session) == 4000


@pytest.mark.parametrize("post", [True, False])
def test_undoing_the_sale_undoes_what_we_owe(session, approver, theirs, post):
    card = theirs.cards[0].card
    sale = sales.record_direct_sale(
        session,
        approver,
        entry_date=LATER,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 10000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
        post_now=post,
    )
    if post:
        entry_undo.reverse_entry(session, approver, entry_of(session, sale), LATER)
    else:
        entry_undo.delete_draft(session, approver, entry_of(session, sale))
    assert card.status == CardStatus.HOLD
    assert owed(session) == 0 == in_books(session, "2240")


def test_a_card_of_theirs_sells_at_a_card_show(session, approver, ours, theirs):
    show = card_shows.open_show(
        session, approver, client_id="TEST-show", name="TEST Novi", show_date=LATER, start_cash_cents=0
    )
    card = theirs.cards[0].card
    picked = [card_shows.CardToSell(card_id=card.id, paid_cents=10600)]
    new = card_shows.NewSale(
        client_id="TEST-1", cards=picked, total_cents=10600, payment_method=PaymentMethod.SHOW_CASH
    )
    card_shows.sell(session, approver, show, new)
    assert owed(session) == 8000 == -in_books(session, "2240")
    card_shows.undo_sale(session, approver, show, "TEST-1")
    assert owed(session) == 0 and card.status == CardStatus.HOLD


def ebay_row(kind, order, net, serial="--", item="--", fee="--", ref="TEST-PAYOUT-1"):
    return (
        f'"Dec 10, 2026","{kind}","{order}","{net}","Dec 15, 2026","{ref}","--","--","TEST theirs","{serial}",'
        f'"{item}","0.00","--","{fee}","{item}","--"'
    )


@pytest.mark.parametrize("came_back", [True, False])
def test_ebay_pays_out_and_refunds_a_card_of_theirs(session, approver, theirs, came_back):
    card = theirs.cards[0].card
    sold = payout_file("90.00", ebay_row("Order", "TEST-O1", "90.00", card.serial, "100.00", "-10.00"))
    [payout] = ebay_payouts.import_ebay_file(session, approver, sold)
    entry = session.get(entry_undo.JournalEntry, payout.entry_id)
    assert lines_by_account(entry) == {"JLJCARDLOT LLC": 9000, "2240": -8000, "4010": -2000, "6041": 1000}
    assert payout.cogs_entry_id is None and owed(session) == 8000
    [row] = completed_sales(session, DAY, date(2026, 12, 31))
    assert (row.price_cents, row.profit_cents) == (2000, 1000)  # eBay's fee comes out of ours

    refunded = payout_file("-100.00", ebay_row("Refund", "TEST-O1", "-100.00", item="-100.00", ref="TEST-PAYOUT-2"))
    ebay_payouts.import_ebay_file(session, approver, refunded)
    assert in_books(session, "9000") == 10000
    [item] = session.scalars(select(SaleItem))
    problems.return_received(session, approver, sale_item_id=item.id, condition_ok=came_back, entry_date=LATER)
    assert in_books(session, "9000") == 0 == in_books(session, "4010")
    assert owed(session) == (0 if came_back else 8000) == -in_books(session, "2240")


def test_their_cards_can_only_be_sold(session, approver, theirs):
    card = theirs.cards[0].card
    with pytest.raises(BookkeepingError, match="belongs to TEST Owner"):
        purchases.send_to_grader(
            session,
            approver,
            entry_date=LATER,
            reference="TEST",
            card_ids=[card.id],
            fee_per_card_cents=2000,
            shipping_and_insurance_cents=0,
            payment=purchases.Payment(PaymentMethod.BANK),
        )
    with pytest.raises(BookkeepingError, match="belongs to TEST Owner"):
        problems.write_off_card(session, approver, card_id=card.id, reason="TEST", entry_date=LATER)
    with pytest.raises(BookkeepingError, match="belongs to TEST Owner"):
        hand_over(session, approver, [card])


def test_giving_back_and_losing_their_cards(session, approver, theirs):
    back, gone = (row.card for row in theirs.cards)
    consignments.give_back(session, approver, theirs, [back.id], LATER)
    with pytest.raises(BookkeepingError):
        sell(session, approver, back)
    entry = consignments.lost(
        session, approver, theirs, card_id=gone.id, owed_cents=4000, entry_date=LATER, post_now=True
    )
    assert lines_by_account(entry) == {"5000": 4000, "2240": -4000} and owed(session) == 4000
    entry_undo.reverse_entry(session, approver, entry, LATER)
    assert owed(session) == 0 and gone.status == CardStatus.HOLD


# Our cards with someone else


def test_our_cards_stay_ours_and_nobody_else_can_sell_them(session, approver, ours):
    before = inventory_summary(session, LATER)
    hand_over(session, approver, ours)
    after = inventory_summary(session, LATER)
    assert (after.cards_in_stock, after.cost_in_stock_cents) == (before.cards_in_stock, before.cost_in_stock_cents)
    assert lot_figures(session)[0].cards_in_stock == 2
    assert in_books(session, "1290") == 6000
    with pytest.raises(BookkeepingError, match="is with TEST Shop"):
        sell(session, approver, ours[0])
    with pytest.raises(BookkeepingError, match="is with TEST Shop"):
        hand_over(session, approver, ours)


def test_a_card_picked_for_a_whatnot_show_stays_here(session, approver, ours):
    picked = [whatnot.PickedCard(ours[0].id, 1000)]
    whatnot.create_show(session, approver, name="TEST stream", show_date=LATER, cards=picked)
    with pytest.raises(BookkeepingError, match="TEST stream"):
        hand_over(session, approver, ours)


def test_a_seller_sells_our_card_and_pays_us(session, approver, ours):
    deal = hand_over(session, approver, ours)
    sold = {"card_id": ours[0].id, "sale_date": LATER, "price_cents": 10000, "post_now": True}
    sale = consignments.sold_by_seller(session, approver, deal, **sold)
    assert lines_by_account(entry_of(session, sale)) == {
        "1200": 8000,
        "6070": 2000,
        "4000": -10000,
        "5000": 3000,
        "1290": -3000,
    }
    assert (sale.channel, ours[0].status) == (Channel.CONSIGNMENT, CardStatus.SOLD)
    assert owed(session, OUT) == 8000 == in_books(session, "1200")
    [row] = completed_sales(session, DAY, LATER)
    assert (row.price_cents, row.profit_cents) == (10000, 5000)
    with pytest.raises(BookkeepingError, match="already sold"):
        consignments.sold_by_seller(session, approver, deal, **sold)
    consignments.pay(
        session,
        approver,
        contact_id=deal.contact_id,
        direction=OUT,
        amount_cents=8000,
        payment_method=PaymentMethod.BANK,
        paid_date=LATER,
    )
    assert owed(session, OUT) == 0 == in_books(session, "1200")


def test_undoing_a_sellers_sale_puts_the_card_back_with_them(session, approver, ours):
    deal = hand_over(session, approver, ours)
    sale = consignments.sold_by_seller(
        session, approver, deal, card_id=ours[0].id, sale_date=LATER, price_cents=10000, fee=1500, post_now=True
    )
    assert owed(session, OUT) == 8500
    entry_undo.reverse_entry(session, approver, entry_of(session, sale), LATER)
    assert ours[0].status == CardStatus.WITH_SELLER and owed(session, OUT) == 0
    assert in_books(session, "1290") == 6000 and consignments.is_open(deal.cards[0])


def test_our_card_comes_back_and_can_go_out_again(session, approver, ours):
    deal = hand_over(session, approver, ours)
    consignments.give_back(session, approver, deal, [ours[0].id], LATER)
    assert (ours[0].status, ours[0].consignment) == (CardStatus.HOLD, None)
    problems.write_off_card(session, approver, card_id=ours[1].id, reason="TEST lost there", entry_date=LATER)
    assert not any(consignments.is_open(row) for row in deal.cards)
    hand_over(session, approver, ours[:1])
    assert ours[0].status == CardStatus.WITH_SELLER


def test_late_ones_are_counted_until_the_cards_are_back(session, approver, theirs):
    assert consignments.late(session, date(2027, 2, 1)) == 0
    assert consignments.late(session, date(2027, 2, 2)) == 1
    consignments.give_back(session, approver, theirs, [row.card_id for row in theirs.cards], LATER)
    assert consignments.late(session, date(2027, 2, 2)) == 0


@pytest.mark.parametrize(
    "terms",
    [
        Terms(None, None, None),
        Terms(None, 2000, 500),
        Terms(None, 10001, None),
        Terms(None, None, -1),
        Terms(date(2026, 12, 9), 2000, None),
    ],
)
def test_a_deal_that_makes_no_sense_is_refused(session, approver, terms):
    with pytest.raises(BookkeepingError):
        take_in(session, approver, terms)


# Over HTTP


def test_the_consignment_page(client):
    headers = sign_in(client, "test-approver")
    deal = {"name": "TEST Owner", "start_date": "2026-12-10", "fee_basis_points": 2000}
    cards = [{"description": "TEST theirs", "lowest_price_cents": 5000, "player": "TEST Player"}]
    made = client.post("/api/consignments/in", json={**deal, "cards": cards}, headers=headers)
    assert made.status_code == 201, made.text
    [card] = made.json()["consignment"]["cards"]
    shown = client.get(f"/api/inventory/cards/{card['card_id']}", headers=headers).json()
    assert shown["consignment"] == {
        "direction": "in",
        "name": "TEST Owner",
        "fee_basis_points": 2000,
        "fee_per_card_cents": None,
    }
    assert (shown["lowest_price_cents"], shown["player"]) == (5000, "TEST Player")
    sale = {
        "entry_date": "2026-12-15",
        "reference": "TEST",
        "cards": [{"card_id": card["card_id"], "price_cents": 10000}],
        "payment_method": "venmo",
        "buyer_state": "OH",
    }
    assert client.post("/api/bookkeeping/events/direct-sale", json=sale, headers=headers).status_code == 200
    page = client.get("/api/consignments", headers=headers).json()
    assert page["balances"][0]["open_cents"] == 8000
    [sold] = page["consignments"][0]["cards"]
    assert sold["state"] == "sold" and sold["sold"][0]["fee_cents"] == 2000
    pay = {
        "contact_id": page["consignments"][0]["contact_id"],
        "direction": "in",
        "amount_cents": 8000,
        "payment_method": "bank",
        "paid_date": "2026-12-16",
    }
    assert client.post("/api/consignments/payments", json=pay, headers=headers).status_code == 201
    assert client.get("/api/consignments", headers=headers).json()["payments"][0]["amount_cents"] == 8000


def test_the_accountant_can_look_but_not_change(client):
    headers = sign_in(client, "test-accountant")
    assert client.get("/api/consignments", headers=headers).status_code == 200
    deal = {"name": "TEST", "start_date": "2026-12-10", "fee_basis_points": 0, "cards": [{"description": "TEST"}]}
    assert client.post("/api/consignments/in", json=deal, headers=headers).status_code == 403
