"""PayPal statements (#145). Every row is made up, in the layout the issue describes."""

import csv
import io
from datetime import date

import pytest
from conftest import account_id, get_user

from cardlot.errors import ImportRefused
from cardlot.models import FeedLine
from cardlot.services import feeds
from cardlot.services.wallet_statements import import_file

COLUMNS = [
    *("Date", "Time", "TimeZone", "Name", "Type", "Status", "Currency", "Gross", "Fee", "Net"),
    *("From Email Address", "To Email Address", "Transaction ID", "Reference Txn ID", "Balance", "Balance Impact"),
]
SAMPLE = """"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","From Email Address","To Email Address","Transaction ID","Reference Txn ID","Balance","Balance Impact"
"01/05/2027","09:00:00","EST","Sample Buyer","Express Checkout Payment","Completed","USD","50.00","-2.00","48.00","buyer@example.com","shop@example.com","0AA00000AA0000001","","48.00","Credit"
"01/06/2027","10:00:00","EST","Sample Buyer","Express Checkout Payment","Pending","USD","20.00","0.00","20.00","buyer@example.com","shop@example.com","0AA00000AA0000002","","48.00","Memo"
"01/07/2027","11:00:00","EST","","General Withdrawal","Completed","USD","-48.00","0.00","-48.00","shop@example.com","","0AA00000AA0000003","","0.00","Debit"
"""  # noqa: E501 - the issue's own file


def paypal_row(transaction_id, kind, gross, balance="", fee="0.00", day="01/05/2027", **more):
    cents = round((float(gross.replace(",", "")) + float(fee)) * 100)
    return {
        "Date": day,
        "Type": kind,
        "Status": "Completed",
        "Currency": "USD",
        "Gross": gross,
        "Fee": fee,
        "Net": f"{cents / 100:,.2f}",
        "Transaction ID": transaction_id,
        "Balance": balance,
        "Balance Impact": "Credit" if cents >= 0 else "Debit",
        **more,
    }


def paypal_file(*rows, columns=COLUMNS):
    out = io.StringIO()
    writer = csv.DictWriter(out, columns, restval="", extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def bring_in(session, approver):
    return lambda text: import_file(session, approver, text, "TEST.csv", "PayPal")


def figures(session):
    """Every PayPal line, oldest first: amount, balance after it, what it is and whether it is flagged."""
    lines = session.query(FeedLine).filter_by(account_id=account_id(session, "PayPal"))
    ordered = sorted(lines, key=lambda line: (line.line_date, -line.id))
    return [(line.amount_cents, line.balance_cents, line.role, bool(line.flag)) for line in ordered]


def test_the_sample_file_gives_the_payment_its_fee_and_the_transfer(session, approver, bring_in):
    result = bring_in("\ufeff" + SAMPLE)
    assert sorted(figures(session)) == sorted(
        [(5000, 5000, "", False), (-200, 4800, "fee", False), (-4800, 0, "transfer", False)]
    )
    assert result.left_out == {"Pending": 1}
    assert "Sample Buyer" in feeds.unmatched_lines(session)[0].description
    summary = feeds.reconcile_summary(session, account_id(session, "PayPal"))
    assert (summary.statement_balance_cents, summary.statement_date) == (0, "2027-01-07")


def test_the_same_and_an_overlapping_file_add_nothing_twice(session, bring_in):
    first = paypal_row("T1", "Mobile Payment", "50.00", "48.00", "-2.00")
    second = paypal_row("T2", "General Payment", "-1,050.00", "-1,002.00", day="01/06/2027")
    third = paypal_row("T3", "Bank Deposit to PP Account ", "1,002.00", "0.00", day="01/06/2027")
    assert len(bring_in(paypal_file(first, second)).added) == 3
    again = bring_in(paypal_file(first, second))
    assert (len(again.added), again.already_in) == (0, 3)
    overlapping = bring_in(paypal_file(third, second))  # newest first, as some downloads are
    assert [(line.amount_cents, line.role) for line in overlapping.added] == [(100200, "transfer")]
    assert overlapping.already_in == 1


def test_a_pending_payment_comes_in_once_it_is_completed(session, bring_in):
    pending = paypal_row("T1", "Mobile Payment", "20.00", Status="Pending", **{"Balance Impact": "Memo"})
    assert bring_in(paypal_file(pending)).added == []
    assert len(bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "20.00", "20.00"))).added) == 1


@pytest.mark.parametrize("status", ["Pending", "Denied", "Canceled", "Expired", "Voided"])
def test_what_is_not_money_yet_stays_out(session, bring_in, status):
    assert bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "20.00", Status=status))).added == []


def test_a_refund_with_its_fee_returned_is_two_flagged_lines(session, bring_in):
    bring_in(
        paypal_file(
            paypal_row("T1", "Mobile Payment", "50.00", "48.00", "-2.00", Status="Refunded"),
            paypal_row("T2", "Payment Refund", "-50.00", "0.00", "2.00", day="01/08/2027"),
        )
    )
    assert sorted(figures(session)) == sorted(
        [(5000, 5000, "", True), (-200, 4800, "fee", True), (-5000, -200, "", True), (200, 0, "fee", True)]
    )


@pytest.mark.parametrize(
    ("row", "why"),
    [
        (paypal_row("T1", "Something New", "5.00"), "doesn't know"),
        (paypal_row("T1", "General Card Deposit", "5.00"), "a card"),
        (paypal_row("T1", "Payment Reversal", "-5.00"), "taken back"),
        (paypal_row("T1", "General Account Hold", "-5.00"), "holds"),
        (paypal_row("T1", "General Withdrawal", "5.00"), "other way"),
    ],
)
def test_what_is_not_certain_waits_flagged(session, bring_in, row, why):
    (line,) = bring_in(paypal_file(row)).added
    assert why in line.flag and line.role == ""


def test_another_currency_never_comes_in_as_dollars(session, bring_in):
    (line,) = bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "10.00", "10.00", Currency="EUR"))).added
    assert line.amount_cents == 0 and line.balance_cents is None
    assert "10.00 EUR" in line.description and "not dollars" in line.flag


def test_a_row_of_nothing_stays_out(session, bring_in):
    result = bring_in(paypal_file(paypal_row("T1", "Something New", "0.00", "0.00")))
    assert result.added == [] and result.left_out["of $0.00"] == 1


def test_a_hold_and_its_release_stay_out_and_leave_the_balance_right(session, bring_in):
    hold = paypal_row("T1", "Account Hold for Open Authorization", "-20.00", "80.00", Status="Completed")
    payment = paypal_row("T2", "Mobile Payment", "10.00", "90.00")
    release = paypal_row(
        "T3", "Reversal of General Account Hold", "20.00", "110.00", day="01/06/2027", **{"Reference Txn ID": "T1"}
    )
    result = bring_in(paypal_file(hold, payment, release))
    assert figures(session) == [(1000, 11000, "", False)]
    assert result.left_out["hold or its release"] == 2


def test_a_release_joins_the_hold_that_came_in_before_it(session, bring_in):
    hold = paypal_row("T1", "General Account Hold", "-20.00")
    release = paypal_row("T2", "Reversal of General Account Hold", "20.00", **{"Reference Txn ID": "T1"})
    bring_in(paypal_file(hold))
    bring_in(paypal_file(hold, release))
    assert sorted(figures(session)) == [(-2000, None, "", True), (2000, None, "", True)]


@pytest.mark.parametrize(
    ("rows", "reason"),
    [
        ([paypal_row("T1", "Mobile Payment", "50.00", fee="-2.00", Net="47.00")], "Row 2: .* don't add up"),
        (
            [
                paypal_row("T1", "Mobile Payment", "50.00", "50.00"),
                paypal_row("T2", "Mobile Payment", "5.00", "60.00", day="01/06/2027"),
            ],
            "Row 3: the balance is \\$60.00, .* lead to \\$55.00",
        ),
        ([paypal_row("T1", "Mobile Payment", "50.00", **{"Balance Impact": "Debit"})], "Balance Impact says Debit"),
        ([paypal_row("T1", "Mobile Payment", "50.00", Gross="a lot")], "'a lot' in Gross is not an amount"),
        ([paypal_row("T1", "Mobile Payment", "50.00", Date="31/01/2027")], "not a date"),
        ([paypal_row("", "Mobile Payment", "50.00")], "no transaction ID"),
        ([paypal_row("T1", "Mobile Payment", "5.00"), paypal_row("T1", "Mobile Payment", "6.00")], "the same trans"),
    ],
)
def test_a_file_that_does_not_add_up_is_refused_whole(session, bring_in, rows, reason):
    with pytest.raises(ImportRefused, match=reason):
        bring_in(paypal_file(*rows))
    assert figures(session) == []


def test_a_missing_column_is_named(session, bring_in):
    columns = [column for column in COLUMNS if column != "Balance Impact"]
    with pytest.raises(ImportRefused, match="no column Balance Impact"):
        bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "50.00"), columns=columns))


def test_a_transaction_that_changed_since_is_refused(session, bring_in):
    bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "50.00")))
    with pytest.raises(ImportRefused, match="came in before as \\$50.00"):
        bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "45.00")))


def test_a_file_never_doubles_what_the_live_feed_brought_in(session, bring_in):
    session.add(
        FeedLine(
            account_id=account_id(session, "PayPal"),
            line_date=date(2027, 1, 5),
            description="TEST",
            amount_cents=4800,
            dedup_key="plaid|TEST",
        )
    )
    session.flush()
    with pytest.raises(ImportRefused, match="live feed"):
        bring_in(paypal_file(paypal_row("T1", "Mobile Payment", "50.00", fee="-2.00")))


def test_one_click_leaves_a_flagged_line_alone(session, approver, bring_in, book):
    book(date(2027, 1, 5), "PayPal", "4000", 500)
    bring_in(paypal_file(paypal_row("T1", "Something New", "5.00")))
    paypal = account_id(session, "PayPal")
    assert feeds.approve_suggested_matches(session, approver, paypal) == 0
    assert len(feeds.unmatched_lines(session, paypal)) == 1
