"""Venmo business statements (#145). Every row is made up, in the layout the issue describes."""

import csv
import io
from datetime import date

import pytest
from conftest import account_id, get_user

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.models import Account, FeedLine
from cardlot.services import business, feeds
from cardlot.services.wallet_statements import import_file

SAMPLE = '''Transaction ID,Date,Time (UTC),Type,Status,Note,From,To,Amount (total),Amount (tip),Amount (tax),Amount (net),Amount (fee),Tax Rate,Tax Exempt,Funding Source,Destination,Beginning Balance,Ending Balance,Statement Period Venmo Fees,Terminal Location,Year to Date Venmo Fees,Disclaimer
"""4000000000000000001""",01/06/2027,01:18:52,Payment,Complete,Sample card,Sample Buyer,Sample Shop,"+ $1,000.00",0,0,$980.90,$19.10,0,FALSE,(None),Venmo balance,0,0,0,Venmo,0,(None)
"""4000000000000000002""",01/08/2027,15:00:00,Standard Transfer,Issued,(None),(None),(None),- $980.90,0,0,0,0,0,FALSE,(None),Sample Bank *0000,0,0,0,Venmo,0,(None)
'''  # noqa: E501 - the issue's own file
# Net and fee the other way round than in the sample, as in some files.
COLUMNS = [
    *("Transaction ID", "Date", "Time (UTC)", "Type", "Status", "Note", "From", "To", "Donor email"),
    *("Amount (total)", "Amount (fee)", "Amount (net)", "Funding Source", "Beginning Balance", "Ending Balance"),
    "Disclaimer",
]
BALANCES_OF = {"Beginning Balance": "$100.00", "Disclaimer": "In case of errors"}


def venmo_row(transaction_id, total, net="", fee="", **more):
    return {
        "Transaction ID": f'"{transaction_id}"',
        "Date": "01/06/2027",
        "Time (UTC)": "18:00:00",
        "Type": "Payment",
        "Status": "Complete",
        "Amount (total)": total,
        "Amount (net)": net or total,
        "Amount (fee)": fee,
        "Funding Source": "(None)" if total.startswith("+") else "Venmo balance",
        **more,
    }


def venmo_file(*rows, columns=COLUMNS):
    out = io.StringIO()
    out.write("Account Activity\n")
    writer = csv.DictWriter(out, columns, restval="", extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


@pytest.fixture
def bring_in(session):
    approver = get_user(session, "test-approver")
    return lambda text: import_file(session, approver, text, "TEST.csv", "Venmo")


def figures(session):
    lines = session.query(FeedLine).filter_by(account_id=account_id(session, "Venmo"))
    return sorted((line.line_date.isoformat(), line.amount_cents, line.role, bool(line.flag)) for line in lines)


def test_the_sample_file_gives_the_payment_its_fee_and_the_transfer(session, bring_in):
    bring_in("\ufeff" + SAMPLE)
    assert figures(session) == [  # 1:18 AM UTC on the 6th is the evening of the 5th in Michigan
        ("2027-01-05", -1910, "fee", False),
        ("2027-01-05", 100000, "", False),
        ("2027-01-08", -98090, "transfer", False),
    ]
    again = bring_in(SAMPLE)
    assert (again.added, again.already_in) == ([], 3)


@pytest.mark.parametrize("fee", ["$1.05", "- $1.05"])
def test_the_balances_are_kept_and_the_last_one_is_the_statements(session, bring_in, fee):
    text = venmo_file(
        BALANCES_OF,
        venmo_row("1", "+ $50.00", "$48.95", fee, Type="Merchant Transaction"),
        venmo_row("2", "- $20.00", Type="Charge", Date="01/07/2027"),
        {"Ending Balance": "$128.95"},
    )
    bring_in(text)
    summary = feeds.reconcile_summary(session, account_id(session, "Venmo"))
    assert (summary.statement_balance_cents, summary.statement_date) == (12895, "2027-01-07")
    assert summary.unmatched_count == 3


def test_a_payment_from_a_bank_or_card_is_flagged_and_leaves_the_balance(session, bring_in):
    from_bank = venmo_row("1", "- $20.00", **{"Funding Source": "Sample Bank *0000"})
    (line,) = bring_in(venmo_file(BALANCES_OF, from_bank, {"Ending Balance": "$100.00"})).added
    assert "Paid from Sample Bank *0000" in line.flag and line.balance_cents == 10000


@pytest.mark.parametrize(
    ("row", "why"),
    [
        (venmo_row("1", "- $20.00", Type="Instant Transfer", Status="Issued"), "doesn't know"),
        (venmo_row("1", "- $20.00", **{"Funding Source": "(None)"}), "doesn't say"),
        (venmo_row("1", "- $20.00", fee="$0.50"), "Only the total"),
        (venmo_row("1", "- $20.00", Type="Standard Transfer"), "not usual"),
        (venmo_row("1", "+ $20.00", Type="Standard Transfer", Status="Issued"), "came back"),
    ],
)
def test_what_is_not_certain_waits_flagged(session, bring_in, row, why):
    (line,) = bring_in(venmo_file(BALANCES_OF, row, {"Ending Balance": "$1.00"})).added
    assert why in line.flag and "balances don't add up" in line.flag
    assert line.role == "" and line.balance_cents is None


def test_a_pending_payment_stays_out(session, bring_in):
    result = bring_in(venmo_file(venmo_row("1", "+ $20.00", Status="Pending")))
    assert result.added == [] and result.left_out == {"Pending": 1}


@pytest.mark.parametrize(
    ("rows", "reason"),
    [
        ([venmo_row("1", "+ $50.00", "$48.95", "$2.00")], "Row 3: .* is not the fee"),
        ([venmo_row("1", "+ $50.00", "$51.00")], "doesn't fit"),
        ([BALANCES_OF, venmo_row("1", "+ $50.00"), {"Ending Balance": "$140.00"}], "lead from \\$100.00 to \\$150.00"),
        ([venmo_row("1", "+ $50.00", Date="2027-01-06")], "not a date and time"),
        ([venmo_row("", "+ $50.00")], "without a transaction ID"),
        ([venmo_row("1", "+ $50.00"), venmo_row("1", "+ $50.00")], "the same transaction ID"),
    ],
)
def test_a_file_that_does_not_add_up_is_refused_whole(session, bring_in, rows, reason):
    with pytest.raises(ImportRefused, match=reason):
        bring_in(venmo_file(*rows))
    assert figures(session) == []


def test_a_missing_column_is_named(bring_in):
    columns = [column for column in COLUMNS if column != "Amount (net)"]
    with pytest.raises(ImportRefused, match="no column Amount \\(net\\)"):
        bring_in(venmo_file(venmo_row("1", "+ $50.00"), columns=columns))


def test_without_a_venmo_account_the_import_says_so(session, bring_in):
    session.query(Account).filter_by(name="Venmo").one().name = "TEST other"
    session.flush()
    with pytest.raises(BookkeepingError, match="Account Venmo is missing from the chart"):
        bring_in(SAMPLE)


@pytest.mark.parametrize(("zone", "day"), [("eastern", "2028-01-01"), ("pacific", "2027-12-31")])
def test_a_line_has_the_day_of_the_business_own_clock(session, bring_in, zone, day):
    """6:30 AM UTC on January 1 is 1:30 AM Eastern, and still the evening of December 31 on the Pacific coast."""
    profile = business.profile(session)
    profile.time_zone = zone
    session.add(profile)
    session.flush()
    bring_in(venmo_file(venmo_row("1", "+ $5.00", Date="01/01/2028", **{"Time (UTC)": "06:30:00"})))
    assert figures(session)[0][0] == day


def test_a_summer_evening_is_on_daylight_time(session, bring_in):
    bring_in(venmo_file(venmo_row("1", "+ $5.00", Date="07/02/2027", **{"Time (UTC)": "03:59:00"})))
    assert figures(session)[0][0] == date(2027, 7, 1).isoformat()
