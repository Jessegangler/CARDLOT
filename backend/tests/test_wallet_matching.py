"""PayPal and Venmo lines against the books (#145): nothing may count twice. Made-up cards and buyers only."""

from datetime import date

import pytest
from conftest import account_id, get_user, lines_by_account
from test_ebay_payouts import stock_card
from test_feeds import bank_file
from test_paypal_statement import paypal_file, paypal_row
from test_venmo_statement import SAMPLE as VENMO_SAMPLE

from cardlot.errors import BookkeepingError
from cardlot.models import FeedLineStatus, JournalEntry
from cardlot.services import expenses, feeds, sales
from cardlot.services.accounts import PaymentMethod
from cardlot.services.reports import net_by_account, net_profit_cents
from cardlot.services.wallet_statements import import_file

BANK = "JLJCARDLOT LLC"
PAYMENT = paypal_row("T1", "Mobile Payment", "50.00", fee="-2.00")


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def paypal(session, approver):
    """Brings a PayPal file in and answers its lines by what they are: "", "fee" or "transfer"."""

    def bring_in(*rows):
        return {line.role: line for line in import_file(session, approver, paypal_file(*rows), "T.csv", "PayPal").added}

    return bring_in


@pytest.fixture
def sell(session, approver):
    def sold(fee_cents=None):
        return sales.record_direct_sale(
            session,
            approver,
            entry_date=date(2027, 1, 5),
            reference="TEST DM sale",
            cards=[sales.SoldCard(stock_card(session, approver).id, 5000)],
            payment_method=PaymentMethod.PAYPAL,
            buyer_state="OH",
            fee_cents=fee_cents,
            post_now=True,
        )

    return sold


def balance(session, code_or_name):
    return net_by_account(session, None, date(2027, 12, 31)).get(account_id(session, code_or_name), 0)


def ok(session, approver, line):
    """What the OK button does with the suggestion."""
    found = feeds.suggest(session, line)
    if found.entry_ids:
        return feeds.match_line(session, approver, line, list(found.entry_ids))
    return feeds.create_from_line(session, approver, line, found.account_id, "TEST")


def test_a_fee_typed_with_the_sale_is_matched_with_its_payment(session, approver, paypal, sell):
    sell(fee_cents=200)
    lines = paypal(PAYMENT)
    assert [found.amount_cents for found in feeds.match_candidates(session, lines[""])] == [5000]
    assert feeds.approve_suggested_matches(session, approver, account_id(session, "PayPal")) == 2
    assert {line.status for line in lines.values()} == {FeedLineStatus.RECONCILED}
    assert (balance(session, "8201"), balance(session, "PayPal")) == (200, 4800)


def test_a_fee_the_sale_does_not_have_goes_on_the_sale(session, approver, paypal, sell):
    sale = sell()
    lines = paypal(PAYMENT)
    with pytest.raises(BookkeepingError, match="First match or book the payment of \\$50.00"):
        ok(session, approver, lines["fee"])
    ok(session, approver, lines[""])
    assert feeds.suggest(session, lines["fee"]).kind == "fee"
    ok(session, approver, lines["fee"])
    assert sale.fee_cents == 200 and sale.items[0].net_after_fees_cents == 4800
    assert (balance(session, "8201"), balance(session, "PayPal")) == (200, 4800)


def test_a_fee_typed_later_is_matched_on_any_day_and_never_booked_again(session, approver, paypal, sell):
    sale = sell()
    lines = paypal(PAYMENT)
    ok(session, approver, lines[""])
    typed = sales.add_fee(session, approver, sale, 200, date(2027, 2, 20), post_now=True)
    with pytest.raises(BookkeepingError, match="in the books already"):
        feeds.create_from_line(session, approver, lines["fee"], account_id(session, "8201"), "TEST")
    assert feeds.suggest(session, lines["fee"]).entry_ids == (typed.id,)
    ok(session, approver, lines["fee"])
    assert balance(session, "8201") == 200


def test_a_fee_of_something_else_goes_to_the_fee_account(session, approver, paypal):
    lines = paypal(PAYMENT)
    feeds.create_from_line(session, approver, lines[""], account_id(session, "4200"), "TEST other income")
    entry = ok(session, approver, lines["fee"])
    assert lines_by_account(entry) == {"8201": 200, "PayPal": -200}


@pytest.mark.parametrize("bank_first", [False, True])
def test_a_withdrawal_in_both_statements_is_one_transfer(session, approver, paypal, bank_first):
    withdrawal = paypal(paypal_row("T3", "General Withdrawal", "-48.00", day="01/07/2027"))["transfer"]
    text = bank_file('"01/12/2027","PAYPAL TRANSFER","","","$48.00",""')
    (deposit,) = feeds.import_bank_file(session, approver, text).added
    first, second = (deposit, withdrawal) if bank_first else (withdrawal, deposit)

    assert feeds.suggest(session, first).kind == "transfer"
    entry = ok(session, approver, first)
    assert feeds.suggest(session, second).entry_ids == (entry.id,)
    assert feeds.approve_suggested_matches(session, approver, second.account_id) == 1

    assert session.query(JournalEntry).count() == 1
    assert (balance(session, BANK), balance(session, "PayPal")) == (4800, -4800)
    another = feeds.import_bank_file(session, approver, bank_file('"01/13/2027","OTHER","","","$48.00",""')).added[0]
    assert feeds.suggest(session, another) is None  # the transfer is used up


def test_a_payment_pulled_from_the_bank_counts_once(session, approver, paypal):
    """$20 of supplies bought with PayPal, which takes the $20 from the bank: one expense, and one transfer."""
    lines = paypal(
        paypal_row("T1", "General Payment", "-20.00"), paypal_row("T2", "Bank Deposit to PP Account ", "20.00")
    )
    text = bank_file('"01/07/2027","PAYPAL INST XFER","","","-$20.00",""')
    (from_bank,) = feeds.import_bank_file(session, approver, text).added
    for wrong in ("4000", "6350"):
        with pytest.raises(BookkeepingError, match="never income or an expense"):
            feeds.create_from_line(session, approver, lines["transfer"], account_id(session, wrong), "TEST")

    feeds.create_from_line(session, approver, lines[""], account_id(session, "6350"), "TEST supplies")
    ok(session, approver, from_bank)
    ok(session, approver, lines["transfer"])

    assert (balance(session, BANK), balance(session, "PayPal"), balance(session, "6350")) == (-2000, 0, 2000)
    assert net_profit_cents(session, date(2027, 1, 1), date(2027, 1, 31)) == -2000


def test_a_buyers_payment_is_not_taken_for_a_transfer_that_waits(session, approver, paypal):
    """$50 of supplies bought with PayPal but paid from the bank leaves a transfer PayPal has no line for. A buyer's $50
    two days later is a sale still to be booked, not that transfer."""
    supplies = paypal(paypal_row("T1", "General Payment", "-50.00", day="01/05/2027"))[""]
    feeds.create_from_line(session, approver, supplies, account_id(session, "6350"), "TEST supplies")
    text = bank_file('"01/06/2027","PAYPAL INST XFER","","","-$50.00",""')
    (from_bank,) = feeds.import_bank_file(session, approver, text).added
    transfer = feeds.create_from_line(session, approver, from_bank, account_id(session, "PayPal"), "TEST to PayPal")

    from_buyer = paypal(paypal_row("T2", "Mobile Payment", "50.00", day="01/08/2027"))[""]
    assert feeds.suggest(session, from_buyer) is None
    assert feeds.approve_suggested_matches(session, approver, from_buyer.account_id) == 0
    assert from_buyer.status == FeedLineStatus.UNMATCHED
    assert transfer.id in [found.entry_id for found in feeds.match_candidates(session, from_buyer)]  # by hand only


def test_a_transfer_line_is_not_matched_to_an_expense(session, approver, paypal):
    expense = expenses.record_expense(
        session,
        approver,
        entry_date=date(2027, 1, 7),
        reference="TEST supplies",
        category=expenses.ExpenseCategory.SHIPPING_SUPPLIES,
        amount_cents=4800,
        payment_method=PaymentMethod.PAYPAL,
        post_now=True,
    )
    line = paypal(paypal_row("T3", "General Withdrawal", "-48.00", day="01/07/2027"))["transfer"]
    assert feeds.suggest(session, line).kind == "transfer"
    with pytest.raises(BookkeepingError, match="never income or an expense"):
        feeds.match_line(session, approver, line, [expense.id])


def test_venmos_fee_goes_to_6040_and_its_transfer_to_the_bank(session, approver):
    lines = {line.role: line for line in import_file(session, approver, VENMO_SAMPLE, "T.csv", "Venmo").added}
    feeds.create_from_line(session, approver, lines[""], account_id(session, "4200"), "TEST")
    ok(session, approver, lines["fee"])
    ok(session, approver, lines["transfer"])
    assert balance(session, "6040") == 1910 and balance(session, "Venmo") == 0
