"""Reports (B9 C), month-end close and lock (B8 A), sales tax quarter (B8 B), profit split (B10 F case 8)."""

import csv
import io
import zipfile
from datetime import date

import pytest
from conftest import account_id, get_user, lines_by_account

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import BankConnection, FeedLine, JournalEntry, PeriodLock
from cardlot.services import (
    expenses,
    feeds,
    ledger,
    partners,
    periods,
    problems,
    purchases,
    receipts,
    reports,
    sales,
    sales_tax_returns,
    statements,
    tax_files,
    year_end,
)
from cardlot.services.accounts import PaymentMethod

BANK = "JLJCARDLOT LLC"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def sell_a_card(session, user, state="MI", day=date(2026, 12, 10)):
    card = purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 12, 1),
        reference="TEST stock",
        cards=[purchases.NewCard("TEST card", 1500)],
        cards_total_cents=1500,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    ).cards[0]
    return sales.record_direct_sale(
        session,
        user,
        entry_date=day,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 4000)],
        payment_method=PaymentMethod.ZELLE,
        buyer_state=state,
        shipping_cents=500,
        post_now=True,
    )


def test_drafts_never_reach_reports(session):
    partner = get_user(session, "test-partner")
    expenses.record_expense(
        session,
        partner,
        entry_date=date(2026, 12, 5),
        reference="TEST draft",
        category=expenses.ExpenseCategory.MEALS,
        amount_cents=999,
        payment_method=PaymentMethod.BANK,
    )
    assert reports.net_profit_cents(session, date(2026, 12, 1), date(2026, 12, 31)) == 0


def test_close_checks_lock_and_unlock(session, approver):
    sell_a_card(session, approver)
    feeds.import_bank_file(
        session,
        approver,
        '"Date","Description","Comments","Check Number","Amount","Balance"\n'
        '"12/10/2026","ZELLE TEST","","","$47.40","$32.40"\n'
        '"12/01/2026","TEST CARD SHOP","","","-$15.00","-$15.00"\n',
    )
    checks = {check.key: check for check in periods.close_checks(session, "2026-12")}
    assert not checks["feeds_matched"].ok
    with pytest.raises(BookkeepingError, match="Cannot lock"):
        periods.lock_month(session, approver, "2026-12")
    feeds.approve_suggested_matches(session, approver, account_id(session, BANK))
    checks = {check.key: check for check in periods.close_checks(session, "2026-12")}
    assert all(check.ok for check in checks.values() if check.blocking), checks
    periods.lock_month(session, approver, "2026-12")
    with pytest.raises(BookkeepingError, match="locked"):
        expenses.record_expense(
            session,
            approver,
            entry_date=date(2026, 12, 20),
            reference="TEST late",
            category=expenses.ExpenseCategory.MEALS,
            amount_cents=100,
            payment_method=PaymentMethod.BANK,
        )
    with pytest.raises(BookkeepingError, match="reason"):
        periods.unlock_month(session, approver, "2026-12", " ")
    periods.unlock_month(session, approver, "2026-12", "TEST accountant fix")


def bank_check(session, month):
    return next(check for check in periods.close_checks(session, month) if check.key == "bank_reconciled")


def test_close_checks_say_amounts_in_dollars(session, book):
    book(date(2026, 12, 5), "9000", "4000", 123_456)
    book(date(2026, 12, 6), "6045", "4000", 2_500)
    details = {check.key: check.detail for check in periods.close_checks(session, "2026-12")}
    assert details["clearing_empty"] == "$1,234.56 still to sort out"
    assert details["inventory_matches"] == "books $0.00, cards $0.00"
    assert details["holds"] == "eBay $25.00, Whatnot $0.00 still held"
    assert details["due_to_member"] == "$0.00 owed"


def test_month_end_uses_the_closing_balance_of_a_day_with_several_lines(session, approver, book):
    book(date(2026, 12, 30), BANK, "4000", 3000)
    feeds.import_bank_file(
        session,
        approver,
        '"Date","Description","Comments","Check Number","Amount","Balance"\n'
        '"12/30/2026","TEST LATER","","","$20.00","$30.00"\n'
        '"12/30/2026","TEST EARLIER","","","$10.00","$10.00"\n',
    )
    assert bank_check(session, "2026-12").ok


def test_month_end_with_only_the_live_feed_works_back_from_todays_balance(session, book):
    bank_id = account_id(session, BANK)
    assert not bank_check(session, "2026-12").ok  # nothing says what the bank held
    book(date(2026, 12, 30), BANK, "4000", 3000)
    session.add_all(
        [
            BankConnection(
                account_id=bank_id,
                environment="sandbox",
                institution_name="Test Bank",
                access_token_encrypted="TEST",
                start_date=date(2026, 12, 1),
                balance_cents=3700,
                balance_date=date(2027, 1, 5),
            ),
            FeedLine(
                account_id=bank_id,
                line_date=date(2027, 1, 4),
                description="TEST January",
                amount_cents=700,
                dedup_key="TEST",
            ),
        ]
    )
    session.flush()
    assert bank_check(session, "2026-12").ok
    assert not bank_check(session, "2026-11").ok  # the feed starts later, so it can't tell


def test_lock_is_approver_only(session):
    with pytest.raises(PermissionDenied):
        periods.lock_month(session, get_user(session, "test-partner"), "2026-12")


def test_sales_tax_quarter_and_payment(session, approver):
    sell_a_card(session, approver, "MI")
    sell_a_card(session, approver, "OH")
    quarter = sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4")
    assert (quarter.taxable_cents, quarter.other_states_cents, quarter.tax_collected_cents) == (
        4000,
        4000,
        240,
    )
    assert quarter.shipping_left_out_cents == 1000 and quarter.tax_owed_cents == 240
    sales_tax_returns.pay_sales_tax(
        session, approver, entry_date=date(2027, 1, 20), state="MI", period="2026-Q4", amount_cents=240
    )
    assert sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4").tax_collected_cents == 240
    with pytest.raises(BookkeepingError, match="quarter"):
        sales_tax_returns.sales_tax_return(session, "MI", "2026-Q5")


def test_a_cancelled_sale_is_not_taxable(session, approver):
    sale = sell_a_card(session, approver)
    problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=date(2026, 12, 11), post_now=True)
    quarter = sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4")
    assert (quarter.taxable_cents, quarter.shipping_left_out_cents, quarter.tax_collected_cents) == (0, 0, 0)


def test_a_years_profit_is_split_once_unless_reversed(session, approver, books):
    entry = periods.split_year_profit(session, approver, 2026)
    with pytest.raises(BookkeepingError, match="already split"):
        periods.split_year_profit(session, approver, 2026)
    ledger.reverse_entry(session, approver, entry, date(2026, 12, 31))
    again = periods.split_year_profit(session, approver, 2026)
    assert lines_by_account(again) == lines_by_account(entry)


def test_the_split_comes_before_locking_december(session, approver):
    """#370: a locked December stays as it is, and unlocking it lets the split post once."""
    expenses.record_other_income(
        session,
        approver,
        entry_date=date(2026, 12, 1),
        reference="TEST income",
        kind=expenses.OtherIncomeKind.YOUTUBE_SPONSOR,
        amount_cents=9000,
        post_now=True,
    )

    def split_check():
        return next(check for check in periods.close_checks(session, "2026-12") if check.key == "profit_split")

    assert not split_check().ok and not split_check().blocking
    lock = PeriodLock(month="2026-12", locked_by_id=approver.id)
    session.add(lock)
    session.flush()
    with pytest.raises(BookkeepingError, match="Unlock it"):
        periods.split_year_profit(session, approver, 2026)
    periods.unlock_month(session, approver, "2026-12", "TEST profit split")
    entry = periods.split_year_profit(session, approver, 2026)
    assert lines_by_account(entry) == {"3000": 9000, "3100": -3000, "3110": -3000, "3120": -3000}
    assert split_check().ok
    with pytest.raises(BookkeepingError, match="already split"):
        periods.split_year_profit(session, approver, 2026)


def test_case_8_year_end_split(session, approver):
    """B10 F case 8: profit $3,000 -> 3100, 3110 and 3120 each +$1,000. Draws close into capital."""
    expenses.record_other_income(
        session,
        approver,
        entry_date=date(2026, 6, 1),
        reference="TEST income",
        kind=expenses.OtherIncomeKind.YOUTUBE_SPONSOR,
        amount_cents=300000,
        post_now=True,
    )
    partners.record_draw(
        session,
        approver,
        entry_date=date(2026, 7, 1),
        partner="lucas",
        amount_cents=10000,
        agreement_note="TEST agreed",
    )
    entry = periods.split_year_profit(session, approver, 2026)
    assert lines_by_account(entry) == {
        "3000": 300000,
        "3100": -100000,
        "3110": -100000 + 10000,
        "3120": -100000,
        "3210": -10000,
    }
    next_year = statements.balance_sheet(session, date(2027, 1, 31), compare=1)
    assert next_year.amounts("Total Assets") == next_year.amounts("Total Liabilities and Equity")
    # Split up, 2026's profit is gone from Retained Earnings in 2027; on Dec 31 it still stands as that year's.
    assert next_year.amounts("Retained Earnings") == (0, 300000 * -1)


def test_year_end_package_holds_every_report_and_the_years_uploads(session, approver, tmp_path):
    sale = sell_a_card(session, approver)
    entry = session.get(JournalEntry, sale.entry_id)
    receipts.attach_receipt(session, approver, entry, b"%PDF-1.4 synthetic", "TEST receipt.pdf", tmp_path)
    sell_a_card(session, approver, day=date(2027, 1, 5))  # in stock on Dec 31
    purchases.record_purchase(
        session,
        approver,
        entry_date=date(2026, 12, 2),
        reference="TEST unsold",
        cards=[purchases.NewCard("TEST unsold card", 700)],
        cards_total_cents=700,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    )
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    (uploads / "20261215-120000-TEST-bank.csv").write_text("synthetic")
    (uploads / "20251215-120000-TEST-old.csv").write_text("last year")
    january_upload = "20270105-090000-TEST-december-statement.csv"
    (uploads / january_upload).write_text("synthetic")
    december_line = (
        '"Date","Description","Comments","Check Number","Amount","Balance"\n"12/30/2026","TEST","","","-$1.00",""'
    )
    feeds.import_bank_file(session, approver, december_line, january_upload)

    data = year_end.year_end_package(session, 2026, tmp_path)

    package = zipfile.ZipFile(io.BytesIO(data))
    assert set(package.namelist()) == {
        "profit-and-loss.csv",
        "balance-sheet.csv",
        "trial-balance.csv",
        "general-ledger.csv",
        "cost-of-goods-by-card.csv",
        "refunds-and-returns.csv",
        "unsold-inventory.csv",
        "sales-tax.csv",
        "READ-ME-FIRST.txt",
        "partner-shares.csv",
        "platform-sales.csv",
        "mileage-log.csv",
        f"receipts/{entry.id}-1-TEST receipt.pdf",
        "uploads/20261215-120000-TEST-bank.csv",
        f"uploads/{january_upload}",
    }
    sold = list(csv.reader(io.StringIO(package.read("cost-of-goods-by-card.csv").decode())))
    assert sold[1][4:] == ["TEST card", "sold", "40.00", "", "15.00", ""]
    unsold = list(csv.reader(io.StringIO(package.read("unsold-inventory.csv").decode())))
    assert unsold[0] == ["Unsold inventory on 2026-12-31"] and unsold[-1] == ["", "Total", "", "22.00"]
    ledger = list(csv.reader(io.StringIO(package.read("general-ledger.csv").decode())))
    assert sum(1 for row in ledger[1:] if row[2] == "TEST sale") >= 2
    quarters = list(csv.reader(io.StringIO(package.read("sales-tax.csv").decode())))
    assert [row[1] for row in quarters[1:]] == ["2026-Q1", "2026-Q2", "2026-Q3", "2026-Q4"]
    assert quarters[4][0] == "MI" and quarters[4][2] == "40.00"
    shares = list(csv.reader(io.StringIO(package.read("partner-shares.csv").decode())))
    assert [row[0] for row in shares[1:]] == ["Jesse", "Lucas", "Jaren", "Total"]
    cover = package.read("READ-ME-FIRST.txt").decode()
    assert "A three-partner LLC taxed as a partnership; each partner holds one third." in cover
    for_others = {tax_files.SCHEDULE_C, tax_files.OWNER_PAY, year_end.CONTRACTORS, year_end.PAYROLL}
    assert "Net profit:" in cover and all(name in cover for name in set(year_end.FILE_GUIDE) - for_others)
    assert not any(name in cover for name in for_others)


def test_tax_summary_splits_the_profit_like_the_profit_split(session, approver):
    sell_a_card(session, approver)  # $40 sale of a $15 card: $25 profit, less nothing else

    summary = year_end.tax_summary(session, 2026)

    assert sum(summary.partner_shares.values()) == summary.net_profit_cents
    assert max(summary.partner_shares.values()) - min(summary.partner_shares.values()) <= 1
    assert set(summary.platform_sales) == {"ebay", "whatnot"}
