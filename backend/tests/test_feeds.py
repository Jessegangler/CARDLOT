"""Bank feed import, suggestions, matching and reconcile (flowchart B7)."""

from datetime import date

import pytest
from conftest import account_id, get_user, lines_by_account
from test_ebay_payouts import CASE_1, stock_card

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Contact, EntryStatus, FeedLine, FeedLineStatus, JournalEntry, PayoutStatus
from cardlot.services import ebay_payouts, expenses, feeds, ledger, purchases, sales
from cardlot.services.accounts import PaymentMethod

BANK = "JLJCARDLOT LLC"
HEADER = '"Date","Description","Comments","Check Number","Amount","Balance"'


def bank_file(*rows):
    return "\n".join([HEADER, *rows]) + "\n"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def test_duplicates_are_skipped(session, approver):
    data = bank_file('"12/16/2026","USPS TEST","","","-$6.00","$994.00"')
    assert len(feeds.import_bank_file(session, approver, data).added) == 1
    again = feeds.import_bank_file(session, approver, data)
    assert (len(again.added), again.skipped_duplicates) == (0, 1)


def test_two_checks_that_only_differ_in_their_number_are_two_lines(session, approver):
    data = bank_file(
        '"12/16/2026","TEST CHECK","","101","-$2.00",""',
        '"12/16/2026","TEST CHECK","","102","-$2.00",""',
        '"12/16/2026","TEST CHECK","","","-$2.00",""',
    )
    first = feeds.import_bank_file(session, approver, data)
    assert [(line.description, line.amount_cents) for line in first.added] == [
        ("TEST CHECK (check 101)", -200),
        ("TEST CHECK (check 102)", -200),
        ("TEST CHECK", -200),
    ]
    again = feeds.import_bank_file(session, approver, data)
    assert (len(again.added), again.skipped_duplicates) == (0, 3)


def test_a_check_dropped_by_an_earlier_import_comes_in_without_doubling_the_other(session, approver):
    without_numbers = bank_file('"12/16/2026","TEST CHECK","","","-$2.00",""')
    (line,) = feeds.import_bank_file(session, approver, without_numbers).added  # as lines were kept before #373
    numbered = bank_file(
        '"12/16/2026","TEST CHECK","","101","-$2.00",""', '"12/16/2026","TEST CHECK","","102","-$2.00",""'
    )
    assert [new.description for new in feeds.import_bank_file(session, approver, numbered).added] == [
        "TEST CHECK (check 102)"
    ]
    assert line.description == "TEST CHECK (check 101)"
    assert feeds.import_bank_file(session, approver, numbered).added == []


def test_payout_deposit_reconciles_itself(session, approver):
    stock_card(session, approver)
    (payout,) = ebay_payouts.import_ebay_file(session, approver, CASE_1)
    feeds.import_bank_file(
        session, approver, bank_file('"12/16/2026","EBAY COM PAYMENTS PTEST-PAYOUT-1","","","$41.03",""')
    )
    assert payout.status == PayoutStatus.RECONCILED
    assert feeds.unmatched_lines(session) == []


def test_same_amount_entry_is_suggested_and_one_click_confirms(session, approver):
    expense = expenses.record_expense(
        session,
        approver,
        entry_date=date(2026, 12, 14),
        reference="TEST supplies",
        category=expenses.ExpenseCategory.SHIPPING_SUPPLIES,
        amount_cents=2500,
        payment_method=PaymentMethod.BANK,
        post_now=True,
    )
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","ULINE TEST","","","-$25.00",""'))
    (line,) = feeds.unmatched_lines(session)
    assert feeds.suggest(session, line).entry_ids == (expense.id,)
    assert feeds.approve_suggested_matches(session, approver, line.account_id) == 1
    assert line.status == FeedLineStatus.RECONCILED and expense.status == EntryStatus.RECONCILED


def test_a_draft_for_the_same_amount_is_pointed_out_so_it_is_not_booked_twice(session, approver):
    expenses.record_expense(
        session,
        approver,
        entry_date=date(2026, 12, 14),
        reference="TEST supplies",
        category=expenses.ExpenseCategory.SHIPPING_SUPPLIES,
        amount_cents=2500,
        payment_method=PaymentMethod.BANK,
    )
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","ULINE TEST","","","-$25.00",""'))
    (line,) = feeds.unmatched_lines(session)
    found = feeds.suggest(session, line)
    assert (found.kind, found.label, found.entry_ids) == ("draft", "TEST supplies", ())
    assert feeds.approve_suggested_matches(session, approver, line.account_id) == 0


def test_split_line_matches_several_entries(session, approver):
    entries = [
        expenses.record_expense(
            session,
            approver,
            entry_date=date(2026, 12, 1),
            reference=f"TEST {n}",
            category=expenses.ExpenseCategory.BANK_FEES,
            amount_cents=amount,
            payment_method=PaymentMethod.BANK,
            post_now=True,
        )
        for n, amount in enumerate([300, 700])
    ]
    feeds.import_bank_file(session, approver, bank_file('"12/20/2026","TEST FEES","","","-$10.00",""'))
    (line,) = feeds.unmatched_lines(session)
    with pytest.raises(BookkeepingError, match="come to"):
        feeds.match_line(session, approver, line, [entries[0].id])
    feeds.match_line(session, approver, line, [e.id for e in entries])
    assert line.status == FeedLineStatus.RECONCILED


def test_create_from_line_saves_rule_used_next_time(session, approver):
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","USPS PO 123","","","-$6.00",""'))
    (line,) = feeds.unmatched_lines(session)
    assert feeds.suggest(session, line) is None
    entry = feeds.create_from_line(
        session, approver, line, account_id(session, "5300"), "TEST postage", save_rule_pattern="usps"
    )
    assert lines_by_account(entry) == {"5300": 600, BANK: -600}
    assert entry.status == EntryStatus.RECONCILED
    feeds.import_bank_file(session, approver, bank_file('"12/18/2026","USPS PO 456","","","-$7.00",""'))
    (next_line,) = feeds.unmatched_lines(session)
    suggestion = feeds.suggest(session, next_line)
    assert suggestion.kind == "rule" and suggestion.account_id == account_id(session, "5300")


def test_only_approver_reconciles(session):
    partner = get_user(session, "test-partner")
    feeds.import_bank_file(session, partner, bank_file('"12/16/2026","TEST","","","-$1.00",""'))
    (line,) = feeds.unmatched_lines(session)
    with pytest.raises(PermissionDenied):
        feeds.create_from_line(session, partner, line, account_id(session, "9000"), "TEST")


def test_reconcile_summary_difference(session, approver):
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","TEST INTEREST","","","$1.00","$1.00"'))
    summary = feeds.reconcile_summary(session, account_id(session, BANK))
    assert (summary.statement_balance_cents, summary.book_balance_cents, summary.difference_cents) == (100, 0, 100)
    (line,) = feeds.unmatched_lines(session)
    feeds.create_from_line(session, approver, line, account_id(session, "7000"), "TEST interest")
    summary = feeds.reconcile_summary(session, account_id(session, BANK))
    assert summary.difference_cents == 0 and summary.unmatched_count == 0


@pytest.mark.parametrize("newest_first", [True, False])
def test_statement_balance_is_the_last_line_of_the_day(session, approver, newest_first):
    """Two lines on the last day: the closing balance is $98.00, whichever order the file lists them in."""
    rows = ['"12/17/2026","TEST FEE","","","-$1.00","$98.00"', '"12/17/2026","TEST FEE","","","-$1.00","$99.00"']
    rows.append('"12/16/2026","TEST DEPOSIT","","","$100.00","$100.00"')
    feeds.import_bank_file(session, approver, bank_file(*(rows if newest_first else rows[::-1])))
    summary = feeds.reconcile_summary(session, account_id(session, BANK))
    assert (summary.statement_balance_cents, summary.statement_date) == (9800, "2026-12-17")


def test_case_3_refund_charged_to_the_bank(session, approver):
    """B10 F case 3: bank -$26.10. 4000 -25.00, 4110 -5.50, 6041 +4.40 returned; card back: 1290 +15, 5000 -15."""
    feeds.import_bank_file(session, approver, bank_file('"11/01/2026","EBAY C TEST","","","-$26.10",""'))
    (line,) = feeds.unmatched_lines(session)
    splits = [
        feeds.LineSplit(account_id(session, "4000"), 2500, "TEST refund item"),
        feeds.LineSplit(account_id(session, "4110"), 550, "TEST refund shipping"),
        feeds.LineSplit(account_id(session, "6041"), -440, "TEST fee returned"),
        feeds.LineSplit(account_id(session, "1290"), 1500, "TEST card back"),
        feeds.LineSplit(account_id(session, "5000"), -1500, "TEST card back"),
    ]
    with pytest.raises(BookkeepingError, match="add up"):
        feeds.create_split_from_line(session, approver, line, splits[:2])
    entry = feeds.create_split_from_line(session, approver, line, splits)
    assert lines_by_account(entry) == {
        BANK: -2610,
        "4000": 2500,
        "4110": 550,
        "6041": -440,
        "1290": 1500,
        "5000": -1500,
    }
    assert line.status == FeedLineStatus.RECONCILED


def record_supplies(session, approver, day, cents):
    return expenses.record_expense(
        session,
        approver,
        entry_date=day,
        reference=f"TEST supplies {cents}",
        category=expenses.ExpenseCategory.SHIPPING_SUPPLIES,
        amount_cents=cents,
        payment_method=PaymentMethod.BANK,
        post_now=True,
    )


def test_find_and_match_offers_the_closest_amount_first(session, approver):
    near = record_supplies(session, approver, date(2026, 12, 10), 2400)
    exact = record_supplies(session, approver, date(2026, 12, 1), 2500)
    record_supplies(session, approver, date(2026, 6, 1), 2500)  # too long before the line
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","ULINE TEST","","","-$25.00",""'))
    (line,) = feeds.unmatched_lines(session)

    candidates = feeds.match_candidates(session, line)

    assert [c.entry_id for c in candidates] == [exact.id, near.id]
    assert candidates[0].amount_cents == -2500


def test_coding_a_line_records_who(session, approver):
    contact = Contact(name="TEST Supplier")
    session.add(contact)
    session.flush()
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","ULINE TEST","","","-$25.00",""'))
    (line,) = feeds.unmatched_lines(session)

    entry = feeds.create_from_line(session, approver, line, account_id(session, "5300"), "Boxes", "", contact.id)

    assert entry.contact_id == contact.id


def test_coding_a_line_to_a_missing_contact_is_refused(session, approver):
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","ULINE TEST","","","-$25.00",""'))
    (line,) = feeds.unmatched_lines(session)
    with pytest.raises(BookkeepingError, match="contact"):
        feeds.create_from_line(session, approver, line, account_id(session, "5300"), "Boxes", "", 999)


def test_notes_on_lines_and_the_accountant_reads_only(session, approver):
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","ULINE TEST","","","-$25.00",""'))
    (line,) = feeds.unmatched_lines(session)

    feeds.set_note(session, get_user(session, "test-partner"), line, "  Ask the accountant  ")
    assert line.note == "Ask the accountant"
    with pytest.raises(PermissionDenied):
        feeds.set_note(session, get_user(session, "test-accountant"), line, "No")


def test_bank_rules_are_edited_and_deleted_by_the_approver_only(session, approver):
    rule = feeds.save_rule(session, approver, " usps ", account_id(session, "5300"), "postage")
    assert rule.pattern == "USPS"

    feeds.update_rule(session, approver, rule.id, "stamps.com", account_id(session, "5300"), "postage online")
    assert (rule.pattern, rule.description) == ("STAMPS.COM", "postage online")
    with pytest.raises(BookkeepingError, match="text to look for"):
        feeds.update_rule(session, approver, rule.id, "  ", account_id(session, "5300"), "")
    with pytest.raises(PermissionDenied):
        feeds.delete_rule(session, get_user(session, "test-accountant"), rule.id)

    feeds.delete_rule(session, approver, rule.id)
    with pytest.raises(BookkeepingError, match="gone already"):
        feeds.delete_rule(session, approver, rule.id)


def test_a_venmo_sale_and_a_venmo_buy_match_their_statement_lines_in_one_click(session, approver):

    card = stock_card(session, approver)
    sales.record_direct_sale(
        session,
        approver,
        entry_date=date(2026, 12, 10),
        reference="TEST DM sale",
        cards=[sales.SoldCard(card.id, 4000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="OH",
        shipping_cents=0,
        post_now=True,
    )
    purchases.record_purchase(
        session,
        approver,
        entry_date=date(2026, 12, 11),
        reference="TEST collection",
        cards=[purchases.NewCard("TEST lot", 80000)],
        cards_total_cents=80000,
        payment=purchases.Payment(PaymentMethod.VENMO),
        post_now=True,
    )
    venmo = account_id(session, "Venmo")
    for day, cents in ((11, 4000), (12, -80000)):
        session.add(
            FeedLine(
                account_id=venmo,
                line_date=date(2026, 12, day),
                description="TEST Venmo",
                amount_cents=cents,
                dedup_key=f"TEST venmo {day}",
            )
        )
    session.flush()

    assert feeds.approve_suggested_matches(session, approver, venmo) == 2
    assert feeds.unmatched_lines(session, venmo) == []


def test_a_cash_sale_in_person_books_to_cash_on_hand(session, approver):
    card = stock_card(session, approver)
    sale = sales.record_direct_sale(
        session,
        approver,
        entry_date=date(2026, 12, 10),
        reference="TEST cash sale",
        cards=[sales.SoldCard(card.id, 2500)],
        payment_method=PaymentMethod.SHOW_CASH,
        buyer_state="MI",
        shipping_cents=0,
        post_now=True,
    )
    entry = session.get(JournalEntry, sale.entry_id)
    assert lines_by_account(entry)["1280"] == 2650  # 1280 Cash-on-Hand: $25 plus 6% Michigan tax


@pytest.mark.parametrize(("undone_on", "still_offered"), [(date(2026, 12, 15), False), (date(2026, 12, 17), True)])
def test_a_voided_entry_is_not_matched_to_a_bank_line(session, approver, undone_on, still_offered):
    entry = expenses.record_expense(
        session,
        approver,
        entry_date=date(2026, 12, 15),
        reference="TEST postage",
        category=expenses.ExpenseCategory.POSTAGE_AND_LABELS,
        amount_cents=600,
        payment_method=PaymentMethod.BANK,
        post_now=True,
    )
    ledger.reverse_entry(session, approver, entry, undone_on)
    (line,) = feeds.import_bank_file(
        session, approver, bank_file('"12/16/2026","USPS TEST","","","-$6.00","$994.00"')
    ).added
    assert bool(feeds.suggest(session, line)) == bool(feeds.match_candidates(session, line)) == still_offered
    assert feeds.approve_suggested_matches(session, approver, line.account_id) == int(still_offered)
