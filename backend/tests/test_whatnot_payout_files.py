"""Whatnot's Ledger and weekly reports (issue #139): what a payout needs before it may be booked. All data is made up."""

import pytest

from cardlot.errors import ImportRefused
from cardlot.imports.whatnot_payout import FileKind, WeeklyType, file_kind, parse_ledger, parse_weekly, read_files
from cardlot.imports.whatnot_payout_check import Problem, check_payouts

# The two files as they stand in the issue.
LEDGER = """\
"Created Date","Amount","Listing ID","Order ID","Message","Status","Transaction Type","Completed Date"
"Jan 14, 2027, 8:15:00 PM","$43.91","900001","800001","Earnings for selling a Sample Rookie Card","COMPLETED","SALES","Jan 16, 2027, 9:00:00 AM"
"Jan 14, 2027, 8:20:00 PM","$17.27","900002","800002","Earnings for selling a Sample Insert Card","COMPLETED","SALES","Jan 16, 2027, 9:05:00 AM"
"Jan 14, 2027, 8:30:00 PM","$3.00","","","Tip from a viewer","COMPLETED","TIP","Jan 16, 2027, 9:10:00 AM"
"Jan 15, 2027, 9:00:00 AM","($1.25) ","","800001","Whatnot platform charge for shipping adjustment","COMPLETED","ADJUSTMENT","Jan 16, 2027, 9:15:00 AM"
"Jan 18, 2027, 10:00:00 AM","($62.93) ","","","Payout","COMPLETED","PAYOUT","Jan 18, 2027, 10:00:00 AM"
"""
WEEKLY = """\
"REPORT_START_DATE","WEEK_NUMBER","ORDER_PLACED_AT_UTC","TRANSACTION_COMPLETED_AT_UTC","SELLER_ID","TRANSACTION_TYPE","TRANSACTION_MESSAGE","ORDER_ID","LISTING_TITLE","LISTING_DESCRIPTION","PRODUCT_CATEGORY","BUY_FORMAT","SALE_TYPE","QUANTITY_SOLD","SKU","COST_OF_GOODS","LIVESTREAM_ID","LIVESTREAM_TITLE","BUYER_NAME","BUYER_STATE","BUYER_COUNTRY","SHIPMENT_ID","TRANSACTION_CURRENCY","TRANSACTION_AMOUNT","BUYER_PAID","ORIGINAL_ITEM_PRICE","COUPON_COST","POST_COUPON_PRICE","SHIPPING_FEE","COMMISSION_FEE","PAYMENT_PROCESSING_FEE","TAX_ON_COMMISSION_FEE","TAX_ON_PAYMENT_PROCESSING_FEE","LEDGER_TRANSACTION_ID"
"2027-01-11 00:00:00",2,"2027-01-15 01:15:00","2027-01-16 14:00:00",1,"ORDER_EARNINGS","Earnings for selling a Sample Rookie Card","800001","Sample Rookie Card","","Baseball","AUCTION","",1,"","","show-1","Sample show","buyer_one","MI","US","700001","USD",43.91,57.99,50.00,0.00,50.00,0.00,4.00,2.09,0.00,0.00,"600001"
"2027-01-11 00:00:00",2,"2027-01-15 01:20:00","2027-01-16 14:05:00",1,"ORDER_EARNINGS","Earnings for selling a Sample Insert Card","800002","Sample Insert Card","","Baseball","AUCTION","",1,"","","show-1","Sample show","buyer_two","OH","US","700002","USD",17.27,26.10,20.00,0.00,20.00,0.00,1.60,1.13,0.00,0.00,"600002"
"2027-01-11 00:00:00",2,"","2027-01-16 14:10:00",1,"TIPS","Tip from a viewer","","","","","","","","","","","","buyer_one","","","","USD",3.00,"","","","","","","","","","600003"
"2027-01-11 00:00:00",2,"","2027-01-16 14:15:00",1,"SHIPPING_CHARGE","Whatnot platform charge for shipping adjustment","800001","","","","","","","","","","","","","","","USD",-1.25,"","","","","","","","","","600004"
"""
LEDGER_HEADER, SALE_1, SALE_2, TIP, CHARGE, PAYOUT = LEDGER.splitlines()
WEEKLY_HEADER, WEEKLY_SALE_1, WEEKLY_SALE_2, WEEKLY_TIP, WEEKLY_CHARGE = WEEKLY.splitlines()


def file_of(*lines):
    return "\n".join(lines) + "\n"


def ledger_row(amount, kind, completed, order="", message="Sample", status="COMPLETED"):
    return f'"Jan 14, 2027, 8:15:00 PM","{amount}","","{order}","{message}","{status}","{kind}","{completed}"'


def weekly_row(amount, kind, completed, order="", transaction_id="", prices=("",) * 6):
    """The six prices: after the coupon, shipping, commission, processing, and the tax on the last two."""
    values = {
        "REPORT_START_DATE": "2027-01-11 00:00:00",
        "TRANSACTION_COMPLETED_AT_UTC": completed,
        "TRANSACTION_TYPE": kind,
        "ORDER_ID": order,
        "TRANSACTION_CURRENCY": "USD",
        "TRANSACTION_AMOUNT": amount,
        "LEDGER_TRANSACTION_ID": transaction_id,
    }
    names = [name.strip('"') for name in WEEKLY_HEADER.split(",")]
    first_price = names.index("POST_COUPON_PRICE")
    values |= zip(names[first_price : first_price + 6], prices, strict=True)
    return ",".join(f'"{values.get(name, "")}"' for name in names)


OTHER_WEEK = file_of(WEEKLY_HEADER, WEEKLY_TIP.replace("2027-01-1", "2027-01-0"))


def check(ledger, *weekly):
    files = [("ledger.csv", ledger.encode()), *((f"week{n}.csv", text.encode()) for n, text in enumerate(weekly))]
    return check_payouts(read_files(files))


def problems(payout):
    return [reason.problem for reason in payout.reasons]


def test_the_files_of_the_issue_are_ready():
    (payout,) = check(LEDGER, WEEKLY).payouts
    assert payout.ready and payout.amount_cents == payout.rows_total_cents == 6293
    assert [row.weekly.transaction_id for row in payout.rows] == ["600001", "600002", "600003", "600004"]
    sale = payout.rows[0].weekly
    assert (sale.price_cents, sale.commission_fee_cents, sale.payment_processing_fee_cents) == (5000, 400, 209)


def test_kind_goes_by_the_headings_in_any_case_and_order():
    assert file_kind(LEDGER) == FileKind.LEDGER and file_kind(WEEKLY) == FileKind.WEEKLY
    assert file_kind("Date,Amount\n") is None and file_kind("") is None
    shuffled = 'ORDER_ID,amount,Created_Date,listing id,Completed Date,Message,Status,Transaction Type\n800001,($1.25) ,"Jan 14, 2027, 8:15:00\u202fPM",-,,Sample,Processing,Sales\n'
    (row,) = parse_ledger(shuffled)
    assert (row.order_id, row.amount_cents, row.listing_id, row.completed_at) == ("800001", -125, "", None)
    without_optional = parse_weekly(file_of(WEEKLY_HEADER.replace('"SKU"', '"Appealed Order Refund"'), WEEKLY_SALE_1))
    assert without_optional[0].amount_cents == 4391


@pytest.mark.parametrize(
    ("ledger", "message"),
    [
        ("Date,Amount\n1,2\n", "other headings"),
        (LEDGER.replace('"Completed Date"', '"Completed Date","Balance"'), "unknown columns: balance"),
        (LEDGER.replace("$43.91", "€43.91"), "line 2: '€43.91' is not an amount in US dollars"),
        (LEDGER.replace("$43.91", ""), "line 2: the amount is missing"),
        (LEDGER.replace("Jan 16, 2027, 9:00:00 AM", ""), "line 2: a date is missing"),
        (LEDGER.replace("Jan 16, 2027, 9:00:00 AM", "16/01/2027"), "could not read the date"),
        (LEDGER_HEADER, "no lines"),
    ],
)
def test_a_file_that_differs_is_refused(ledger, message):
    with pytest.raises(ImportRefused, match=message):
        check(ledger, WEEKLY)


def test_exactly_one_ledger_is_needed():
    with pytest.raises(ImportRefused, match="Add the Whatnot Ledger"):
        read_files([("week.csv", WEEKLY.encode())])
    twice = [("a.csv", LEDGER.encode()), ("b.csv", LEDGER.encode())]
    assert len(read_files(twice).ledger) == 5
    with pytest.raises(ImportRefused, match="two different"):
        read_files([*twice, ("c.csv", file_of(LEDGER_HEADER, SALE_1).encode())])


@pytest.mark.parametrize(
    "title", ['2023 "Rookie" Card', 'Lot "A", "B","C", rare', 'Slab 6"', '"Gem" Card', 'Big 5"" Card, "']
)
def test_quotes_in_a_title_are_repaired(title):
    message = f"Earnings for selling a {title}"
    rows = parse_ledger(LEDGER.replace("Earnings for selling a Sample Rookie Card", message))
    assert len(rows) == 5 and rows[0].message == message.replace('""', '"')
    assert (rows[0].amount_cents, rows[0].order_id, rows[0].raw_type) == (4391, "800001", "SALES")
    assert check(LEDGER.replace("Sample Rookie Card", title), WEEKLY).payouts[0].ready


def test_a_row_that_cannot_be_repaired_is_refused():
    with pytest.raises(ImportRefused, match="line 2: the cells can't be told apart"):
        parse_ledger(LEDGER.replace('"900001",', ""))
    with pytest.raises(ImportRefused, match="same cells as the headings"):
        parse_weekly(WEEKLY.replace('"Sample Rookie Card"', '"Sample "Rookie", Card"'))


def test_a_payout_with_a_plus_and_the_payouts_after_each_other():
    later_sale = ledger_row("$10.00", "SALES", "Jan 18, 2027, 10:00:01 AM", "800003")
    second = ledger_row("$10.00", "PAYOUT", "Jan 20, 2027, 10:00:00 AM")
    in_balance = ledger_row("$1.00", "TIP", "Jan 21, 2027, 10:00:00 AM")
    ledger = LEDGER.replace("($62.93) ", "$62.93")
    prices = ("12.00", "0", "1.00", "1.00", "0", "0")
    next_week = weekly_row("10.00", "ORDER_EARNINGS", "2027-01-18 15:00:01", "800003", "600005", prices=prices)
    next_week = next_week.replace("2027-01-11", "2027-01-18")
    result = check(ledger + file_of(in_balance, second, later_sale), WEEKLY, file_of(WEEKLY_HEADER, next_week))
    assert [(payout.amount_cents, payout.ready) for payout in result.payouts] == [(6293, True), (1000, True)]
    assert [row.ledger.amount_cents for row in result.after_last_payout] == [100]


def test_refund_and_giveaway_charge():
    refund = ledger_row("($17.27)", "ADJUSTMENT", "Jan 16, 2027, 9:20:00 AM", "800002", "Refund")
    giveaway = ledger_row(
        "($3.10) ",
        "ADJUSTMENT",
        "Jan 16, 2027, 9:30:00 AM",
        "800009",
        "Charged deduction of $3.10 for giveaway order 9",
    )
    ledger = file_of(LEDGER_HEADER, SALE_1, SALE_2, refund, giveaway, PAYOUT.replace("62.93", "40.81"))
    prices = ("-20.00", "0", "-1.60", "-1.13", "0", "0")
    weekly_refund = weekly_row("-17.27", "ORDER_REFUND", "2027-01-16 14:20:00", "800002", "600006", prices=prices)
    (payout,) = check(ledger, WEEKLY + weekly_refund + "\n").payouts
    assert payout.ready
    assert payout.rows[2].weekly.type == WeeklyType.ORDER_REFUND
    assert payout.rows[3].weekly is None and payout.rows[3].note == "Not in the weekly reports."


def test_a_held_row_is_in_no_payout():
    result = check(LEDGER + ledger_row("$99.00", "SALES", "", "800009", status="Processing"), WEEKLY)
    assert result.payouts[0].ready and [row.amount_cents for row in result.processing] == [9900]


def test_a_missing_week_is_named_once():
    tuesday = ledger_row("$5.00", "TIP", "Jan 26, 2027, 9:00:00 AM")
    payout = ledger_row("($5.00)", "PAYOUT", "Jan 27, 2027, 9:00:00 AM")
    first, second = check(LEDGER + file_of(tuesday, payout), OTHER_WEEK).payouts
    assert [reason.message for reason in first.reasons] == ["Add the weekly report for January 11 to 17."]
    assert [reason.message for reason in second.reasons] == ["Add the weekly report for January 25 to 31."]
    assert [str(week) for week in first.missing_weeks] == ["2027-01-11"]


def test_near_monday_the_unknown_time_zone_leaves_two_weeks():
    sunday_evening = LEDGER.replace("Jan 16, 2027, 9:00:00 AM", "Jan 17, 2027, 9:00:00 PM")
    assert check(sunday_evening, WEEKLY).payouts[0].ready
    (payout,) = check(sunday_evening, OTHER_WEEK).payouts
    assert "Add the weekly report for January 11 to 17 or January 18 to 24." in [r.message for r in payout.reasons]


def test_rows_that_do_not_add_up():
    again = file_of(SALE_1.replace("Jan 16", "Jan 19"), PAYOUT.replace("Jan 18", "Jan 20"))
    first, second = check(LEDGER.replace("$3.00", "$3.01") + again, WEEKLY.replace(",3.00,", ",3.01,")).payouts
    assert problems(first) == [Problem.FIRST_PAYOUT_NOT_PROVEN] and "can't be proven" in first.reasons[0].message
    assert problems(second)[0] == Problem.DOES_NOT_ADD_UP and "$43.91, not $62.93" in second.reasons[0].message


@pytest.mark.parametrize(
    ("old", "new", "problem", "message"),
    [
        (",4.00,2.09,", ",4.00,2.10,", Problem.WEEKLY_LINE_DOES_NOT_ADD_UP, "price less fees of $43.90"),
        ('"USD",43.91', '"CAD",43.91', Problem.NOT_US_DOLLARS, "'CAD'"),
        (
            '"USD",43.91',
            '"USD",43.90',
            Problem.SALE_NOT_IN_REPORT,
            "(Ledger line 2, order 800001) has no line of its own",
        ),
        ('"SHIPPING_CHARGE"', '"SURPRISE"', Problem.UNKNOWN_TYPE, "'SURPRISE'"),
    ],
)
def test_a_wrong_weekly_line_stops_its_payout(old, new, problem, message):
    (payout,) = check(LEDGER, WEEKLY.replace(old, new)).payouts
    assert problems(payout) == [problem]
    assert message in payout.reasons[0].message


def test_unknown_ledger_type_and_status():
    (payout,) = check(LEDGER.replace('"TIP"', '"ADS"'), WEEKLY).payouts
    assert problems(payout) == [Problem.UNKNOWN_TYPE]
    (payout,) = check(LEDGER + ledger_row("$1.00", "SALES", "", status="FAILED"), WEEKLY).payouts
    assert problems(payout) == [Problem.UNKNOWN_STATUS]


def test_a_failed_payout_coming_back_is_flagged():
    back = PAYOUT.replace("($62.93) ", "$62.93").replace("Jan 18", "Jan 20")
    payouts = check(LEDGER + back, WEEKLY).payouts
    assert all(Problem.FAILED_PAYOUT in problems(payout) for payout in payouts)
    adjustment = ledger_row("$62.93", "ADJUSTMENT", "Jan 20, 2027, 9:00:00 AM", message="Payout returned by the bank")
    assert problems(check(LEDGER + adjustment, WEEKLY).payouts[0]) == [Problem.FAILED_PAYOUT]


def test_two_identical_amounts():
    """Two equal tips can stand in for each other. Two lines that would book differently can't."""
    ledger = file_of(LEDGER_HEADER, TIP, TIP, PAYOUT.replace("62.93", "6.00"))
    second_tip = WEEKLY_TIP.replace("600003", "600007")
    (payout,) = check(ledger, file_of(WEEKLY_HEADER, WEEKLY_TIP, second_tip)).payouts
    assert payout.ready and {row.weekly.transaction_id for row in payout.rows} == {"600003", "600007"}
    assert payout.rows[0].note == "2 equal lines in the weekly reports fit this row."

    # The later tip's line comes first in the file, but only the later tip can have it.
    later_tip = TIP.replace("Jan 16", "Jan 17")
    ledger = file_of(LEDGER_HEADER, TIP, later_tip, PAYOUT.replace("62.93", "6.00"))
    later_line = second_tip.replace("2027-01-16 14:10:00", "2027-01-16 20:30:00")
    (payout,) = check(ledger, file_of(WEEKLY_HEADER, later_line, WEEKLY_TIP)).payouts
    assert [row.weekly.transaction_id for row in payout.rows] == ["600003", "600007"]

    other_card = WEEKLY_SALE_1.replace("Sample Rookie Card", "Another Card").replace("600001", "600008")
    (payout,) = check(LEDGER, WEEKLY + other_card).payouts
    assert problems(payout) == [Problem.MORE_THAN_ONE_MATCH] and payout.rows[0].weekly is None


def test_one_weekly_line_never_serves_two_sales():
    ledger = file_of(LEDGER_HEADER, SALE_1, SALE_1, PAYOUT.replace("62.93", "87.82"))
    # The same report twice, and once more inside a file for another week, is still one sale.
    for reports in ([WEEKLY], [WEEKLY, WEEKLY, WEEKLY.replace("2027-01-11", "2027-01-04")]):
        (payout,) = check(ledger, *reports).payouts
        assert problems(payout) == [Problem.SALE_NOT_IN_REPORT]


def test_overlapping_reports_without_transaction_ids():
    tip = weekly_row("3.00", "TIPS", "2027-01-16 14:10:00")
    ledger = file_of(LEDGER_HEADER, TIP, TIP, TIP, PAYOUT.replace("62.93", "9.00"))
    (payout,) = check(ledger, file_of(WEEKLY_HEADER, tip, tip), file_of(WEEKLY_HEADER, tip)).payouts
    assert [row.weekly is not None for row in payout.rows] == [True, True, False]
