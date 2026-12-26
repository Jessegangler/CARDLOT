"""Booking Whatnot payouts (issue #139), from the files dropped together in Reconcile. All data is made up."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account
from sqlalchemy import select
from test_ebay_payouts import entries
from test_payout_batch import as_file, bank_lines
from test_whatnot_payout_files import LEDGER, LEDGER_HEADER, WEEKLY, WEEKLY_HEADER, file_of, ledger_row, weekly_row

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.models import (
    CardStatus,
    Channel,
    EntrySource,
    FeedLineStatus,
    MatchMethod,
    Payout,
    PayoutStatus,
    SaleItem,
    ShowResult,
)
from cardlot.services import accounts as acct
from cardlot.services import ebay_payouts, ledger, purchases, sale_lookup, uploads, whatnot
from cardlot.services.payout_batch import ApprovedPayout, BatchStatus, approve_payouts, review_files
from cardlot.services.whatnot import CardResult, PickedCard

REF = "WN-20270118-100000"
DAY = "Jan 16, 2027, 9:00:00 AM"
UTC = "2027-01-16 14:00:00"
FILES = [as_file("week.csv", WEEKLY), as_file("ledger.csv", LEDGER)]


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def show(session, user, *cards, finish=True):
    """A show on January 14 where each (title, price, bundle) sold. Every card cost us $5.00."""
    stock = purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 12, 1),
        reference="TEST stock",
        cards=[purchases.NewCard(title, 500) for title, _price, _bundle in cards],
        cards_total_cents=500 * len(cards),
        payment=purchases.Payment(acct.PaymentMethod.BANK),
        post_now=True,
    ).cards
    made = whatnot.create_show(session, user, "TEST show", date(2027, 1, 14), [PickedCard(c.id, 1000) for c in stock])
    if finish:
        results = [
            CardResult(card.id, ShowResult.SOLD, price, bundle)
            for card, (_title, price, bundle) in zip(stock, cards, strict=True)
        ]
        whatnot.record_results(session, user, made, results)
    return stock


ROOKIE, INSERT = ("Sample Rookie Card", 5000, None), ("Sample Insert Card", 2000, None)


def sale_files(*sales):
    """A payout of sales without fees, from (order, title, price before the coupon, price after it)."""
    ledger_rows, weekly = [], []
    for order, title, before, after in sales:
        ledger_rows.append(ledger_row(f"${after}", "SALES", DAY, order))
        row = weekly_row(after, "ORDER_EARNINGS", UTC, order, f"t{order}", (after, 0, 0, 0, 0, 0)).split(",")
        names = [name.strip('"') for name in WEEKLY_HEADER.split(",")]
        for name, value in {
            "LISTING_TITLE": title,
            "ORIGINAL_ITEM_PRICE": before,
            "ORDER_PLACED_AT_UTC": "2027-01-15 01:15:00",
        }.items():
            row[names.index(name)] = f'"{value}"'
        weekly.append(",".join(row))
    total = sum(float(after) for _order, _title, _before, after in sales)
    ledger_rows.append(ledger_row(f"${total:.2f}", "PAYOUT", "Jan 18, 2027, 10:00:00 AM"))
    return [
        as_file("ledger.csv", file_of(LEDGER_HEADER, *ledger_rows)),
        as_file("week.csv", file_of(WEEKLY_HEADER, *weekly)),
    ]


def book(session, user, files, line_id=None, files_dir=None):
    (result,) = approve_payouts(session, user, files, [ApprovedPayout(REF, line_id)], files_dir)
    return result


def book_with_deposit(session, user, files, amount):
    (line,) = bank_lines(session, user, ("01/20/2027", "ACH CREDIT 123", amount))
    result = book(session, user, files, line.id)
    assert result.reconciled and line.status == FeedLineStatus.RECONCILED
    return result.payout


def test_the_payout_of_the_issue_is_booked_to_the_cent(session, approver, tmp_path):
    cards = show(session, approver, ROOKIE, INSERT)
    (row,) = review_files(session, approver, FILES)
    assert row.payout_ref == REF and row.status == BatchStatus.NEEDS_A_LOOK and "Tip from a viewer" in row.reason
    assert not session.scalars(select(Payout)).all()

    payout = book(session, approver, FILES, files_dir=tmp_path).payout
    sales, cost = entries(session, payout)
    # 70.00 sold, 8.82 fees, 1.25 postage and a 3.00 tip that waits: 62.93.
    booked = lines_by_account(sales)
    accounts = (acct.SALE_OF_GOODS, acct.WHATNOT_FEES, acct.SHIPPING_AND_POSTAGE, acct.CLEARING, acct.BUSINESS_BANK)
    assert booked == dict(zip(accounts, (-7000, 882, 125, -300, 6293), strict=True))
    assert sorted(lines_by_account(cost).values()) == [-1000, 1000]
    assert sales.reference == f"Whatnot Payout {REF}" and sales.channel == Channel.WHATNOT
    assert [line.card_id for line in payout.lines[:2]] == [card.id for card in cards]
    assert payout.lines[0].match_method == MatchMethod.SHOW
    items = session.scalars(select(SaleItem).order_by(SaleItem.id)).all()
    # The first order's postage adjustment comes off its own card.
    assert [item.net_after_fees_cents for item in items] == [5000 - 609 - 125, 2000 - 273]
    kept = [path.read_text("utf-8-sig") for path in (tmp_path / "uploads").iterdir()]
    assert len(kept) == 2 and not any("buyer_one" in text for text in kept)

    ebay_payouts.approve_payout(session, approver, payout)
    assert payout.status == PayoutStatus.POSTED
    assert whatnot.booked_card_ids(session, whatnot.load_show(session, 1)) == {card.id for card in cards}


def test_a_clean_payout_finds_its_deposit_by_amount_and_date(session, approver):
    show(session, approver, ROOKIE)
    files = sale_files(("1", "Sample Rookie Card", "50.00", "50.00"))
    (row,) = review_files(session, approver, files)
    assert row.status == BatchStatus.BLOCKED and "No open $50.00 deposit" in row.reason
    (line,) = bank_lines(session, approver, ("01/20/2027", "ACH CREDIT 123", "50.00"))
    (row,) = review_files(session, approver, files)
    assert row.status == BatchStatus.READY and row.deposit.id == line.id
    assert book(session, approver, files, line.id).reconciled and line.status == FeedLineStatus.RECONCILED
    (row,) = review_files(session, approver, files)
    assert row.status == BatchStatus.BLOCKED and row.reason == "This payout is already booked."


def test_a_payout_that_is_not_complete_is_never_booked(session, approver):
    show(session, approver, ROOKIE, INSERT)
    other_week = as_file("week.csv", file_of(WEEKLY_HEADER, weekly_row("1.00", "TIPS", "2027-01-05 01:00:00")))
    other_week = as_file("week.csv", other_week.data.decode().replace("2027-01-11", "2027-01-04"))
    (row,) = review_files(session, approver, [FILES[1], other_week])
    assert row.status == BatchStatus.BLOCKED and "Add the weekly report for January 11 to 17." in row.reason
    assert "Add the weekly report" in book(session, approver, [FILES[1], other_week]).problem
    (row,) = review_files(session, approver, [FILES[0]])
    assert row.status == BatchStatus.BLOCKED and "Add the Whatnot Ledger too" in row.reason
    assert not session.scalars(select(Payout)).all()


@pytest.mark.parametrize("source", [EntrySource.XERO_HISTORY, EntrySource.QUICKBOOKS_HISTORY])
def test_a_payout_in_the_history_from_before_is_refused(session, approver, source):
    bank, clearing = (acct.account_id(session, code) for code in (acct.BUSINESS_BANK, acct.CLEARING))
    ledger.create_draft(
        session,
        approver,
        entry_date=date(2027, 1, 20),
        reference="WHATNOT deposit",
        source=source,
        lines=[ledger.LineInput(bank, debit_cents=6293), ledger.LineInput(clearing, credit_cents=6293)],
    )
    (row,) = review_files(session, approver, FILES)
    assert row.status == BatchStatus.BLOCKED and "already in the history" in row.reason


def test_the_show_says_which_card_with_a_coupon_and_a_two_for_one(session, approver):
    pair = [("Sample Pair One", 1200, 1), ("Sample Pair Two", 800, 1)]
    show(session, approver, ROOKIE, *pair)
    files = sale_files(("1", "Another title", "50.00", "45.00"), ("2", "Two for one", "20.00", "20.00"))
    book_with_deposit(session, approver, files, "65.00")
    items = session.scalars(select(SaleItem).order_by(SaleItem.id)).all()
    assert [item.price_cents for item in items] == [4500, 1200, 800]


def test_equal_prices_go_by_the_title_and_otherwise_a_person_picks(session, approver):
    first, second = show(session, approver, ("Sample A", 2000, None), ("Sample B", 2000, None))
    files = sale_files(("1", "Lot 8", "20.00", "20.00"), ("2", "Lot 7", "20.00", "20.00"))
    payout = book(session, approver, files).payout
    assert payout.lines[0].card_id is None and "Pick the card" in payout.lines[1].review_reason
    assert {card.id for card in ebay_payouts.title_suggestions(session, payout.lines[1])} == {first.id, second.id}
    ebay_payouts.match_line(session, approver, payout, payout.lines[0].id, second.id)
    with pytest.raises(BookkeepingError, match="already sold"):
        ebay_payouts.match_line(session, approver, payout, payout.lines[1].id, second.id)
    ebay_payouts.match_line(session, approver, payout, payout.lines[1].id, first.id)
    assert payout.status == PayoutStatus.POSTED


def test_an_order_that_names_its_card_goes_first(session, approver):
    cards = show(session, approver, ("Sample A", 2000, None), ("Sample B", 2000, None))
    files = sale_files(("1", "Sample B", "20.00", "20.00"), ("2", "Lot 7", "20.00", "20.00"))
    payout = book_with_deposit(session, approver, files, "40.00")
    assert [line.card_id for line in payout.lines] == [cards[1].id, cards[0].id]


def test_a_card_in_an_open_show_waits_for_its_results(session, approver):
    (card,) = show(session, approver, ROOKIE, finish=False)
    payout = book(session, approver, sale_files(("1", "Sample Rookie Card", "50.00", "50.00"))).payout
    with pytest.raises(BookkeepingError, match="Save the results of the show first"):
        ebay_payouts.match_line(session, approver, payout, payout.lines[0].id, card.id)
    assert card.status != CardStatus.SOLD


def test_a_refund_asks_for_the_card_as_on_ebay(session, approver):
    (card,) = show(session, approver, ROOKIE)
    files = sale_files(("1", "Sample Rookie Card", "50.00", "50.00"))
    payout = book_with_deposit(session, approver, files, "50.00")
    payout.lines.append(
        type(payout.lines[0])(row_number=9, kind="refund", order_number="1", item_cents=-5000, net_cents=-5000)
    )
    session.flush()
    (item,) = session.scalars(select(SaleItem)).all()
    assert item.card_id == card.id and sale_lookup.waiting_item_ids(session) == {item.id}


def test_a_refund_of_an_order_in_an_earlier_payout_is_booked_with_the_later_one(session, approver):
    show(session, approver, ROOKIE, INSERT)
    first = sale_files(("1", "Sample Rookie Card", "50.00", "50.00"))
    book_with_deposit(session, approver, first, "50.00")
    ledger_csv = file_of(
        LEDGER_HEADER,
        ledger_row("$50.00", "SALES", DAY, "1"),
        ledger_row("$50.00", "PAYOUT", "Jan 18, 2027, 10:00:00 AM"),
        ledger_row("$20.00", "SALES", "Jan 19, 2027, 9:00:00 AM", "2"),
        ledger_row("-$5.00", "SALES", "Jan 19, 2027, 9:30:00 AM", "1"),
        ledger_row("$15.00", "PAYOUT", "Jan 20, 2027, 10:00:00 AM"),
    )
    later = "2027-01-19 14:00:00"
    week = file_of(
        WEEKLY_HEADER,
        weekly_row("50.00", "ORDER_EARNINGS", UTC, "1", "t1", (50, 0, 0, 0, 0, 0)),
        weekly_row("20.00", "ORDER_EARNINGS", later, "2", "t2", (20, 0, 0, 0, 0, 0)),
        weekly_row("-5.00", "ORDER_REFUND", later, "1", "t3", (-5, 0, 0, 0, 0, 0)),
    )
    rows = review_files(session, approver, [as_file("ledger.csv", ledger_csv), as_file("week.csv", week)])
    assert rows[0].reason == "This payout is already booked."
    assert rows[1].payout is not None, rows[1].reason


def test_one_whatnot_file_elsewhere_says_where_they_go(session, approver):
    with pytest.raises(ImportRefused, match="together"):
        uploads.import_upload(session, approver, LEDGER.encode(), "ledger.csv", files_dir=None)
