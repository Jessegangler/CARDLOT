"""Every way to sell on eBay comes in right (#476), from orders and from payout files. Made-up data only; the figures are
worked out by hand."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.models import (
    CardStatus,
    Channel,
    EbayConnection,
    FeedLine,
    FeedLineStatus,
    JournalEntry,
    Notification,
    PayoutStatus,
    SaleItem,
    SalePileItem,
)
from cardlot.services import accounts as acct
from cardlot.services import (
    cards,
    consignments,
    double_sales,
    ebay_account,
    ebay_orders,
    ebay_payouts,
    low_value_cards,
    named_piles,
    payout_fetch,
    problems,
    purchases,
    reports,
    sale_changes,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.ebay_matching import FromPile

COLUMNS = [
    "Transaction creation date",
    "Type",
    "Order number",
    "Net amount",
    "Payout date",
    "Payout ID",
    "Item ID",
    "Item title",
    "Custom label",
    "Quantity",
    "Item subtotal",
    "Shipping and handling",
    "Final Value Fee - fixed",
    "Final Value Fee - variable",
    "Gross transaction amount",
    "Description",
]
ORDER_ID = "TEST-ORDER-1"


def payout_file(*rows, ref="TEST-PAYOUT-1"):
    """Each row is what differs from an empty one, by column name."""
    lines = [",".join(COLUMNS)]
    for row in rows:
        whole = {
            "Transaction creation date": '"Dec 10, 2026"',
            "Payout date": '"Dec 15, 2026"',
            "Payout ID": ref,
            "Type": "Order",
            "Order number": ORDER_ID,
            **row,
        }
        lines.append(",".join(str(whole.get(column, "--")) for column in COLUMNS))
    return "\n".join(lines) + "\n"


def sale_row(label="", item="9.00", shipping="1.00", fee="-1.30", net="8.70", quantity=1, **more):
    return {
        "Custom label": label or "--",
        "Quantity": quantity,
        "Item subtotal": item,
        "Shipping and handling": shipping,
        "Final Value Fee - variable": fee,
        "Net amount": net,
        **more,
    }


class FakeEbay:
    environment = "production"

    def __init__(self):
        self.orders = []

    def seller_token(self, _refresh_token, _scopes=()):
        return "TEST-token"

    def changed_orders(self, _token, _since):
        return self.orders

    def order(self, _token, order_id):
        return next(order for order in self.orders if order["orderId"] == order_id)


def order(*lines, cancelled=False, order_id=ORDER_ID):
    state = "CANCELED" if cancelled else "NONE_REQUESTED"
    return {"orderId": order_id, "cancelStatus": {"cancelState": state}, "lineItems": list(lines)}


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def ebay(session, monkeypatch):
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    return FakeEbay()


def stock(session, user, cost_cents, description="2023 TEST Base", count=1):
    return purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 11, 1),
        reference="TEST stock",
        cards=[purchases.NewCard(description, cost_cents, count)],
        cards_total_cents=cost_cents,
        payment=purchases.Payment(PaymentMethod.BANK),
    ).cards[0]


def check(session, ebay, *orders):
    ebay.orders = list(orders)
    ebay_orders.check_orders(session, ebay)


def booked(session, payout):
    entries = [session.get(JournalEntry, entry_id) for entry_id in (payout.entry_id, payout.cogs_entry_id) if entry_id]
    return [lines_by_account(entry) for entry in entries]


def titles(session):
    return [note.title for note in session.scalars(select(Notification).order_by(Notification.id))]


# Several of the same card


def check_three_of_ten_are_booked(session, group, payout):
    """Three of ten that cost $10.00 together sell for $9.00 and $1.00 shipping, less $1.30: $8.70, cost $3.00."""
    assert payout.status == PayoutStatus.POSTED
    assert booked(session, payout) == [
        {"4000": -900, "4110": -100, "6041": 130, "JLJCARDLOT LLC": 870},
        {"5000": 300, "1290": -300},
    ]
    assert (group.group_count, group.cost_cents) == (7, 700)
    items = session.scalars(select(SaleItem)).all()
    assert [(item.price_cents, item.cost_cents, item.net_after_fees_cents) for item in items] == [(300, 100, 290)] * 3


def test_several_of_a_group_come_out_once_when_the_order_comes_first(session, approver, ebay):
    group = stock(session, approver, 1000, count=10)
    three = order({"sku": group.serial, "quantity": 3})
    check(session, ebay, three)
    check(session, ebay, three)  # the same order again
    assert titles(session) == [f"3 x {group.serial} sold on eBay"]
    assert group.group_count == 10  # nothing moves before the payout
    file = payout_file(sale_row(group.serial, quantity=3))
    (payout,) = ebay_payouts.import_ebay_file(session, approver, file)
    check_three_of_ten_are_booked(session, group, payout)
    with pytest.raises(ImportRefused, match="already booked"):
        ebay_payouts.import_ebay_file(session, approver, file)
    check(session, ebay, three)
    cards.card_leaving(session, [group], Channel.DIRECT, whole_groups=True)  # nothing of it waits any more


def test_several_of_a_group_come_out_once_when_the_file_comes_first(session, approver, ebay):
    group = stock(session, approver, 1000, count=10)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(group.serial, quantity=3)))
    check(session, ebay, order({"sku": group.serial, "quantity": 3}))
    check_three_of_ten_are_booked(session, group, payout)
    assert titles(session) == []
    cards.card_leaving(session, [group], Channel.DIRECT, whole_groups=True)


def test_uneven_cents_of_several_cards_add_up(session, approver):
    group = stock(session, approver, 1001, count=3)
    row = sale_row(group.serial, item="10.00", shipping="0.00", fee="-1.01", net="8.99", quantity=3)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(row))
    items = session.scalars(select(SaleItem)).all()
    assert [item.price_cents for item in items] == [334, 333, 333]
    assert sum(item.cost_cents for item in items) == 1001 and group.status == CardStatus.SOLD
    assert sum(item.net_after_fees_cents for item in items) == payout.net_cents == 899


def test_cards_of_a_group_that_ebay_sold_cannot_leave_until_the_order_is_cancelled(session, approver, ebay):
    group = stock(session, approver, 300, count=3)
    check(session, ebay, order({"sku": group.serial, "quantity": 2}))
    cards.card_leaving(session, [group], Channel.IN_PERSON)  # the third may still go
    cards.take_one_sold(group, Channel.IN_PERSON)
    with pytest.raises(BookkeepingError, match="eBay sold 2 of the 2 here"):
        cards.card_leaving(session, [group], Channel.IN_PERSON)
    check(session, ebay, order({"sku": group.serial, "quantity": 2}, cancelled=True))
    cards.card_leaving(session, [group], Channel.IN_PERSON, whole_groups=True)
    assert group.group_count == 2


def test_more_sold_than_a_group_has_asks_once_and_takes_nothing(session, approver, ebay):
    group = stock(session, approver, 200, count=2)
    three = order({"sku": group.serial, "quantity": 3})
    check(session, ebay, three)
    check(session, ebay, three)
    assert titles(session) == [f"eBay sold 3 of {group.serial}, but 2 are left"]
    file = payout_file(sale_row(group.serial, quantity=3))
    (payout,) = ebay_payouts.import_ebay_file(session, approver, file)
    assert payout.status == PayoutStatus.DRAFT and group.group_count == 2
    assert "sold 3 cards at once, but only 2" in payout.lines[0].review_reason
    right = stock(session, approver, 500, count=5)
    ebay_payouts.match_line(session, approver, payout, payout.lines[0].id, right.id)
    assert payout.status == PayoutStatus.POSTED and (group.group_count, right.group_count) == (2, 2)
    check(session, ebay, three)
    assert len(titles(session)) == 1
    cards.card_leaving(session, [group], Channel.DIRECT, whole_groups=True)  # the wrong group is free again


def test_one_of_several_cards_comes_back(session, approver):
    group = stock(session, approver, 1000, count=10)
    ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(group.serial, quantity=3)))
    refund = {"Type": "Refund", "Item subtotal": "-3.00", "Net amount": "-3.00"}
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(refund, ref="TEST-PAYOUT-2"))
    assert booked(session, payout) == [{"4000": 300, "JLJCARDLOT LLC": -300}]
    item = session.scalars(select(SaleItem)).first()
    entry = problems.return_received(
        session, approver, sale_item_id=item.id, condition_ok=True, entry_date=date(2026, 12, 20)
    )
    assert lines_by_account(entry) == {"1290": 100, "5000": -100}
    assert (group.group_count, group.cost_cents) == (8, 800)


# A lot: many cards in one listing


@pytest.fixture
def lot(session, approver):
    """Three cards that cost $10, $20 and $30, with asking prices of $60, $90 and $150: a fifth, 30% and half."""
    made = []
    for cost, asking in ((1000, 6000), (2000, 9000), (3000, 15000)):
        card = stock(session, approver, cost, description=f"2023 TEST Star {asking}")
        card.listed_price_cents, card.ebay_item_id = asking, "110000000001"
        made.append(card)
    return made


# Sold for $200.00 with $5.00 shipping, less $25.00 in fees.
LOT = {"item": "200.00", "shipping": "5.00", "fee": "-25.00", "net": "180.00", "Item ID": "110000000001"}


def check_lot_is_booked(session, lot, payout):
    assert payout.status == PayoutStatus.POSTED
    assert booked(session, payout) == [
        {"4000": -20000, "4110": -500, "6041": 2500, "JLJCARDLOT LLC": 18000},
        {"5000": 6000, "1290": -6000},
    ]
    assert {card.status for card in lot} == {CardStatus.SOLD}
    items = session.scalars(select(SaleItem).order_by(SaleItem.card_id)).all()
    assert len({item.sale_id for item in items}) == 1
    assert [(item.price_cents, item.cost_cents, item.net_after_fees_cents) for item in items] == [
        (4000, 1000, 3600),
        (6000, 2000, 5400),
        (10000, 3000, 9000),
    ]
    entry = session.get(JournalEntry, payout.entry_id)
    income = {line.card_id: line.credit_cents for line in entry.lines if line.account.code == "4000"}
    assert income == {card.id: price for card, price in zip(lot, (4000, 6000, 10000), strict=True)}


def test_a_lot_with_its_serials_in_the_label_sells_every_card(session, approver, ebay, lot):
    label = " ".join(card.serial for card in lot)
    sold = order({"sku": label, "quantity": 1})
    check(session, ebay, sold)
    check(session, ebay, sold)
    assert titles(session) == ["3 cards sold on eBay"]
    with pytest.raises(BookkeepingError, match="Sold on eBay, waiting for payout"):
        cards.card_leaving(session, [lot[1]], Channel.IN_PERSON)
    file = payout_file(sale_row(label, **LOT))
    (payout,) = ebay_payouts.import_ebay_file(session, approver, file)
    check_lot_is_booked(session, lot, payout)
    check(session, ebay, sold)
    assert len(titles(session)) == 1
    with pytest.raises(ImportRefused, match="already booked"):
        ebay_payouts.import_ebay_file(session, approver, file)


def test_cards_that_share_a_listing_are_asked_about_once(session, approver, ebay, lot):
    sold = order({"legacyItemId": "110000000001", "quantity": 1})
    check(session, ebay, sold)
    check(session, ebay, sold)
    assert titles(session) == [f"eBay order {ORDER_ID}: which cards were sold?"]
    assert not any(card.ebay_order_id for card in lot)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(**LOT)))
    line = payout.lines[0]
    assert payout.status == PayoutStatus.DRAFT and "3 cards have this Item ID" in line.review_reason
    assert ebay_payouts.title_suggestions(session, line) == lot
    picked = [ebay_payouts.PickedCard(card.id) for card in lot]
    with pytest.raises(BookkeepingError, match="picked twice"):
        ebay_payouts.match_line_to_cards(session, approver, payout, line.id, [*picked, picked[0]])
    ebay_payouts.match_line_to_cards(session, approver, payout, line.id, picked)
    check_lot_is_booked(session, lot, payout)


def test_a_lot_whose_file_comes_first_is_not_asked_about_again(session, approver, ebay, lot):
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(**LOT)))
    check(session, ebay, order({"legacyItemId": "110000000001", "quantity": 1}))
    assert titles(session) == []
    ebay_payouts.match_line_to_cards(
        session, approver, payout, payout.lines[0].id, [ebay_payouts.PickedCard(card.id) for card in lot]
    )
    check_lot_is_booked(session, lot, payout)


def test_a_lot_with_a_card_that_is_gone_takes_none_of_its_cards(session, approver, lot):
    cards.take_one_sold(lot[2], Channel.IN_PERSON)
    label = " + ".join(card.serial for card in lot)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row(label, **LOT)))
    assert "cannot be sold twice" in payout.lines[0].review_reason
    assert [card.status for card in lot[:2]] == [CardStatus.HOLD] * 2 and session.scalars(select(SaleItem)).all() == []


def test_a_cancelled_lot_frees_every_card_and_a_card_that_left_sold_twice(session, approver, ebay, lot):
    label = " ".join(card.serial for card in lot)
    cards.take_one_sold(lot[0], Channel.IN_PERSON)
    check(session, ebay, order({"sku": label, "quantity": 1}))
    assert titles(session) == ["2 cards sold on eBay", f"Sold twice: {lot[0].serial}"]
    assert double_sales.open_ones(session)[0].other_cards == 2  # cancelling takes those along
    check(session, ebay, order({"sku": label, "quantity": 1}, cancelled=True))
    assert not any(card.ebay_order_id for card in lot)


def test_a_lot_with_part_of_a_group_and_a_card_that_comes_back(session, approver):
    single, group = stock(session, approver, 500), stock(session, approver, 1000, count=10)
    # $16.00 for one card and three of the group. All are worth under $5, so each card gets a fourth.
    row = sale_row(item="16.00", shipping="0.00", fee="-2.00", net="14.00")
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(row))
    picked = [ebay_payouts.PickedCard(single.id), ebay_payouts.PickedCard(group.id, 3)]
    ebay_payouts.match_line_to_cards(session, approver, payout, payout.lines[0].id, picked)
    assert booked(session, payout)[1] == {"5000": 800, "1290": -800}
    items = session.scalars(select(SaleItem).order_by(SaleItem.id)).all()
    assert [(item.price_cents, item.net_after_fees_cents) for item in items] == [(400, 350)] * 4
    problems.return_received(
        session, approver, sale_item_id=items[0].id, condition_ok=True, entry_date=date(2026, 12, 20)
    )
    assert (single.status, single.cost_cents, group.group_count) == (CardStatus.HOLD, 500, 7)


# Pick your card: one listing with many choices


def test_a_listing_with_choices_sells_only_the_card_that_was_chosen(session, approver, ebay, lot):
    """eBay gives each choice its own Custom Label. All of them have the listing's item number."""
    first, second, third = lot
    chosen = [{"sku": card.serial, "legacyItemId": "110000000001", "quantity": 1} for card in (first, third)]
    check(session, ebay, order(*chosen))
    assert [card.ebay_order_id for card in lot] == [ORDER_ID, "", ORDER_ID]
    rows = [
        sale_row(first.serial, item="60.00", shipping="5.00", fee="-8.00", net="57.00", **{"Item ID": "110000000001"}),
        sale_row(third.serial, item="150.00", shipping="0.00", fee="-19.00", net="131.00"),
    ]
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(*rows))
    check(session, ebay, order(*chosen))
    assert payout.status == PayoutStatus.POSTED and second.status == CardStatus.HOLD
    items = session.scalars(select(SaleItem).order_by(SaleItem.id)).all()
    assert [(item.card_id, item.net_after_fees_cents - item.cost_cents) for item in items] == [
        (first.id, 5700 - 1000),
        (third.id, 13100 - 3000),
    ]
    assert len(titles(session)) == 1


# Low-value cards, counted out of their pile


@pytest.fixture
def box(session, approver):
    """A Dollar box with 200 cards that cost $20.00."""
    pile = named_piles.save_pile(session, approver, "Dollar box", 100)
    low_value_cards.add_cards(
        session, approver, move_date=date(2026, 11, 1), cards=200, cost_cents=2000, pile_id=pile.id
    )
    return pile


def left_in(session, pile):
    left = low_value_cards.pool(session, pile_id=pile.id)
    return left.cards, left.cost_cents


BULK = {"item": "30.00", "shipping": "5.00", "fee": "-5.00", "net": "30.00"}
BULK_BOOKED = [
    {"4000": -3000, "4110": -500, "6041": 500, "JLJCARDLOT LLC": 3000},
    {"5000": 1000, "1290": -1000},
]


def test_a_bulk_lot_is_counted_out_of_its_pile_once(session, approver, ebay, box):
    sold = order({"sku": "Dollar box x100", "quantity": 1})
    check(session, ebay, sold)
    file = payout_file(sale_row("Dollar box x100", **BULK))
    (payout,) = ebay_payouts.import_ebay_file(session, approver, file)
    check(session, ebay, sold)
    with pytest.raises(ImportRefused, match="already booked"):
        ebay_payouts.import_ebay_file(session, approver, file)
    assert payout.status == PayoutStatus.POSTED and booked(session, payout) == BULK_BOOKED
    assert left_in(session, box) == (100, 1000)
    item = session.scalars(select(SalePileItem)).one()
    assert (item.count, item.cost_cents, item.net_after_fees_cents) == (100, 1000, 3000)


def test_a_pile_without_a_number_asks_and_a_draft_made_again_takes_the_cards_once(session, approver, box):
    rows = [sale_row("Dollar box", **BULK), sale_row("Dollar box x50", item="5.00", shipping="0", fee="0", net="5.00")]
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(*rows))
    line = payout.lines[0]
    assert payout.status == PayoutStatus.DRAFT and "doesn't say how many" in line.review_reason
    assert left_in(session, box) == (150, 1500)
    with pytest.raises(BookkeepingError, match="has 150 left"):
        ebay_payouts.match_line_to_pile(session, approver, payout, line.id, FromPile(box.id, 151))
    ebay_payouts.match_line_to_pile(session, approver, payout, line.id, FromPile(box.id, 100))
    assert payout.status == PayoutStatus.POSTED and left_in(session, box) == (50, 500)


def test_pile_cards_leave_on_the_day_the_bank_shows_also_over_the_end_of_a_month(session, approver, box):
    file = payout_file(sale_row("Dollar box x100", **BULK, **{"Payout date": '"Dec 30, 2026"'}))
    (payout,) = ebay_payouts.import_ebay_file(session, None, file, by_itself=True)
    new_year = low_value_cards.pool(session, as_of=date(2026, 12, 31), pile_id=box.id)
    assert new_year.cards == 100
    bank = acct.find_account_id(session, acct.BUSINESS_BANK)
    shown = {"line_date": date(2027, 1, 2), "description": f"EBAY {payout.payout_ref}", "amount_cents": 3000}
    session.add(FeedLine(account_id=bank, status=FeedLineStatus.UNMATCHED, dedup_key="TEST", **shown))
    session.flush()

    ebay_payouts.approve_payout(session, approver, payout)

    entries = [session.get(JournalEntry, each) for each in (payout.entry_id, payout.cogs_entry_id)]
    assert {entry.entry_date for entry in entries} == {date(2027, 1, 2)}
    for day, cards_left in ((date(2026, 12, 31), 200), (date(2027, 1, 2), 100)):
        left = low_value_cards.pool(session, as_of=day, pile_id=box.id)
        assert (left.cards, left.cost_cents) == (cards_left, cards_left * 10)
        gone = reports.net_by_account(session, None, day).get(acct.account_id(session, acct.CARD_INVENTORY), 0)
        assert gone == left.cost_cents - 2000


def test_two_lines_of_one_file_never_take_more_than_the_pile_has(session, approver, box):
    rows = [sale_row("Dollar box x150", **BULK), sale_row("Dollar box x60", **BULK)]
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(*rows))
    assert payout.lines[0].pile_item_id and "has 50 left" in payout.lines[1].review_reason
    assert left_in(session, box) == (50, 500)


def test_a_pile_name_on_a_logged_card_is_only_where_it_is_kept(session, approver, box):
    card = stock(session, approver, 500)
    card.ebay_item_id = "110000000002"
    row = sale_row("Dollar box", **BULK, **{"Item ID": "110000000002"})
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(row))
    assert payout.lines[0].card_id == card.id and left_in(session, box) == (200, 2000)


def test_pile_cards_that_come_back_bring_their_cost(session, approver, box):
    ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row("Dollar box x100", **BULK)))
    refund = {"Type": "Refund", "Item subtotal": "-7.50", "Net amount": "-7.50"}
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(refund, ref="TEST-PAYOUT-2"))
    assert booked(session, payout) == [{"4000": 750, "JLJCARDLOT LLC": -750}]
    item = session.scalars(select(SalePileItem)).one()
    day = date(2026, 12, 20)
    with pytest.raises(BookkeepingError, match="Between 1 and 100"):
        problems.pile_cards_returned(session, approver, pile_item_id=item.id, cards_back=101, entry_date=day)
    entry = problems.pile_cards_returned(session, approver, pile_item_id=item.id, cards_back=25, entry_date=day)
    assert lines_by_account(entry) == {"1290": 250, "5000": -250}
    assert left_in(session, box) == (125, 1250) and (item.returned, item.refunded_cents) == (25, 750)
    # The money on the day of the payout, as in the books, and the cards on the day they came back.
    changes = sale_changes.sale_changes(session)
    assert [(each.day, each.refunded_cents, each.cards_back, each.cost_back_cents) for each in changes] == [
        (payout.deposit_date, 750, 0, 0),
        (day, 0, 25, 250),
    ]


def test_someone_elses_pile_owes_its_owner_until_the_cards_come_back(session, approver):
    terms = consignments.Terms(due_date=None, fee_basis_points=2000, fee_per_card_cents=None)
    deal = consignments.take_in(
        session,
        approver,
        owner="TEST Owner",
        reach="",
        start_date=date(2026, 11, 1),
        terms=terms,
        cards=[],
        piles=[consignments.NewPile("Their box", 100)],
    )
    pile = deal.piles[0]
    ebay_payouts.import_ebay_file(session, approver, payout_file(sale_row("Their box x100", **BULK)))
    item = session.scalars(select(SalePileItem)).one()
    assert (item.owner_cents, item.cost_cents, left_in(session, pile)) == (2400, 0, (0, 0))
    refund = {"Type": "Refund", "Item subtotal": "-30.00", "Net amount": "-30.00"}
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(refund, ref="TEST-PAYOUT-2"))
    assert booked(session, payout) == [{"9000": 3000, "JLJCARDLOT LLC": -3000}]
    entry = problems.pile_cards_returned(
        session, approver, pile_item_id=item.id, cards_back=100, entry_date=date(2026, 12, 20)
    )
    assert lines_by_account(entry) == {"2240": 2400, "4010": 600, "9000": -3000}
    assert item.owner_cents == 0 and left_in(session, pile) == (100, 0)


def test_the_screens_pick_a_lot_and_a_pile_and_take_pile_cards_back(client):
    """The same through the API: what the Payouts and the Returns screens send and read."""
    headers = sign_in(client, "test-approver")
    factory = client.app.state.session_factory
    with session_scope(factory) as session:
        user = get_user(session, "test-approver")
        ids = [stock(session, user, cost).id for cost in (300, 100)]
        low_value_cards.add_cards(session, user, move_date=date(2026, 11, 1), cards=200, cost_cents=2000)
        rows = [sale_row(), sale_row(**BULK)]
        (payout,) = ebay_payouts.import_ebay_file(session, user, payout_file(*rows))
        base = f"/api/bookkeeping/payouts/{payout.id}/lines"
        lot_line, pile_line = [line.id for line in payout.lines]
    picked = {"cards": [{"card_id": card_id} for card_id in ids]}
    assert client.post(f"{base}/{lot_line}/match", json=picked, headers=headers).status_code == 200
    pile = {"pile": {"pile_id": None, "count": 100}}
    payout = client.post(f"{base}/{pile_line}/match", json=pile, headers=headers).json()
    lot, bulk = payout["lines"]
    assert payout["status"] == "posted"
    assert (len(lot["serials"]), lot["cards_sold"], lot["profit_cents"]) == (2, 2, 870 - 400)
    assert (bulk["pile"], bulk["cards_sold"], bulk["profit_cents"]) == ("100 x Low-value cards", 100, 3000 - 1000)
    (sale,) = client.get("/api/bookkeeping/sale-records", headers=headers).json()
    back = f"/api/bookkeeping/events/sale-pile-items/{sale['pile_items'][0]['id']}/returned"
    body = {"entry_date": "2026-12-20", "cards_back": 10, "post_now": True}
    assert client.post(back, json=body, headers=headers).json()["entry"]["status"] == "posted"


# Auctions, accepted offers, several listings in one order, and the fees that come with them


@pytest.mark.parametrize("asking_cents", [100, 12000], ids=["auction from $1.00", "offer below $120.00"])
def test_the_price_really_paid_counts_and_not_the_one_on_the_listing(session, approver, ebay, asking_cents):
    card = stock(session, approver, 2000)
    card.listed_price_cents = asking_cents
    check(session, ebay, order({"sku": card.serial, "quantity": 1, "lineItemCost": {"value": "71.00"}}))
    row = sale_row(card.serial, item="71.00", shipping="4.00", fee="-10.00", net="65.00")
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(row))
    assert booked(session, payout) == [
        {"4000": -7100, "4110": -400, "6041": 1000, "JLJCARDLOT LLC": 6500},
        {"5000": 2000, "1290": -2000},
    ]
    item = session.scalars(select(SaleItem)).one()
    assert (item.price_cents, item.net_after_fees_cents - item.cost_cents) == (7100, 4500)


def test_an_auction_nobody_paid_for_gives_the_card_back_when_it_is_cancelled(session, approver, ebay):
    card = stock(session, approver, 2000)
    won = {"sku": card.serial, "quantity": 1}
    check(session, ebay, order(won))
    with pytest.raises(BookkeepingError, match="waiting for payout"):
        cards.card_leaving(session, [card], Channel.DIRECT)
    check(session, ebay, order(won, cancelled=True))
    check(session, ebay, order(won, cancelled=True))
    assert (card.status, card.ebay_order_id, card.cost_cents) == (CardStatus.HOLD, "", 2000)
    check(session, ebay, order(won, order_id="TEST-ORDER-2"))  # the next buyer
    assert card.ebay_order_id == "TEST-ORDER-2"


class OrderOfTwo(FakeEbay):
    """One order abroad for two listings, $60.00 and $20.00, as eBay answers it. The label cost $8.00."""

    def __init__(self, serials):
        super().__init__()
        self.serials = serials

    def order(self, _token, _order_id):
        lines = [
            {
                "lineItemId": serial,
                "sku": serial,
                "quantity": 1,
                "lineItemCost": {"value": price},
                "deliveryCost": {"shippingCost": {"value": "2.00"}},
            }
            for serial, price in zip(self.serials, ("60.00", "20.00"), strict=True)
        ]
        return {"orderId": ORDER_ID, "lineItems": lines}

    def payout_transactions(self, _token, _payout_id):
        fees = [
            [("FINAL_VALUE_FEE", "8.00"), ("AD_FEE", "3.00"), ("INTERNATIONAL_FEE", "1.00")],
            [("FINAL_VALUE_FEE", "3.00"), ("SUBTITLE_FEE", "1.00")],
        ]
        charged = [
            {
                "lineItemId": serial,
                "marketplaceFees": [{"feeType": kind, "amount": {"value": value}} for kind, value in of_line],
            }
            for serial, of_line in zip(self.serials, fees, strict=True)
        ]
        shared = {"orderId": ORDER_ID, "transactionDate": "2026-12-10T17:00:00.000Z"}
        return [
            {
                **shared,
                "transactionType": "SALE",
                "bookingEntry": "CREDIT",
                "amount": {"value": "68.00"},
                "orderLineItems": charged,
            },
            {**shared, "transactionType": "SHIPPING_LABEL", "bookingEntry": "DEBIT", "amount": {"value": "8.00"}},
        ]


def test_two_listings_in_one_order_share_the_label_and_every_fee_has_an_account(session, approver):
    first, second = stock(session, approver, 1000), stock(session, approver, 500)
    ebay = OrderOfTwo([first.serial, second.serial])
    sent = {"payoutId": "TEST-PAYOUT-1", "payoutDate": "2026-12-15T17:00:00.000Z", "amount": {"value": "60.00"}}
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_fetch.as_file(ebay, "TEST", sent))
    assert payout.status == PayoutStatus.POSTED
    assert booked(session, payout) == [
        {"4000": -8000, "4110": -400, "6041": 1600, "5300": 800, "JLJCARDLOT LLC": 6000},
        {"5000": 1500, "1290": -1500},
    ]
    items = session.scalars(select(SaleItem).order_by(SaleItem.id)).all()
    assert len({item.sale_id for item in items}) == 1
    # $60 + $2 - $12 in fees - $6 of the label, and $20 + $2 - $4 - $2.
    assert [item.net_after_fees_cents for item in items] == [4400, 1600]


@pytest.mark.parametrize("what", ["Promoted Listings - General fee", "Insertion fee", "Reserve price fee"])
def test_a_fee_on_a_line_of_its_own_is_a_fee_and_not_in_clearing(session, approver, what):
    row = {"Type": "Other fee", "Net amount": "-2.50", "Description": what}
    (payout,) = ebay_payouts.import_ebay_file(session, approver, payout_file(row))
    assert payout.status == PayoutStatus.POSTED
    assert booked(session, payout) == [{"6041": 250, "JLJCARDLOT LLC": -250}]
