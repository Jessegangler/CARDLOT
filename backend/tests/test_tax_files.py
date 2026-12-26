"""The year-end package leads with what fits the business (#435). All names and amounts are made up."""

from __future__ import annotations

import csv
import io
from datetime import date

import pytest
from conftest import get_user
from sqlalchemy import select
from test_owners import JUNE, earn, new_business, own  # noqa: F401 (new_business is a fixture)
from test_tax_filing import START, cover_and_files, files_as

from cardlot.models import Account, EntrySource
from cardlot.services import accounts as acct
from cardlot.services import booking, features, owner_accounts, reports, tax_files, year_end
from cardlot.services.ledger import LineInput

LAST = date(2026, 12, 31)


def rows_of(files, name):
    return list(csv.reader(io.StringIO(files[name].decode("utf-8-sig"))))


def book(db, *lines, source=EntrySource.MANUAL):
    """Debits above zero, credits below, by account code. They add up to nothing."""
    inputs = [
        LineInput(acct.account_id(db, code), debit_cents=max(cents, 0), credit_cents=max(-cents, 0))
        for code, cents in lines
    ]
    approver = get_user(db, "test-approver")
    booking.book(db, approver, entry_date=JUNE, reference="TEST", source=source, lines=inputs, post_now=True)


def listed_files(cover):
    return [line.split()[0] for line in cover.split("Files (CSV")[1].splitlines() if line.startswith("  ")]


def test_one_person_gets_the_books_by_the_lines_of_schedule_c(new_business, tmp_path):  # noqa: F811
    db = new_business
    own(db, START, Ann=100)
    files_as(db, "individual", "owners_return")
    db.scalars(select(Account).where(Account.code == "4300")).one().active = True
    book(db, ("9000", 50_000), ("4000", -50_000))
    book(db, ("4300", 1_000), ("5000", 20_000), ("5300", 1_500), ("6041", 6_000), ("9000", -28_500))
    book(db, ("6230", 800), ("8000", 300), ("6240", 250), ("9000", -1_350))
    book(db, ("9000", 40), ("7000", -40))

    cover, files = cover_and_files(db, tmp_path)
    table = rows_of(files, tax_files.SCHEDULE_C)

    totals = {row[0]: row[4] for row in table if row[1].startswith("Total: ")}
    assert totals == {
        "1": "500.00",
        "2": "10.00",
        "4": "200.00",
        "10": "60.00",
        "18": "15.00",
        "24b": "8.00",
        "27b": "2.50",
        "?": "-2.60",  # interest earned less a gift to charity
    }
    [profit] = [row[4] for row in table if row[1] == "Net profit in the books"]
    assert profit == "201.90" == f"{reports.net_profit_cents(db, START, LAST) / 100:.2f}"
    assert listed_files(cover)[:2] == [tax_files.SCHEDULE_C, "profit-and-loss.csv"]
    assert tax_files.OWNER_PAY not in files


@pytest.mark.parametrize("treatment", ["s_corporation", "c_corporation"])
def test_a_corporation_gets_what_its_owners_took_out(new_business, tmp_path, treatment):  # noqa: F811
    db = new_business
    own(db, START, Ann=60, Bo=40)
    files_as(db, "llc", treatment)
    book(db, ("9000", 30_000), ("3100", -30_000), source=EntrySource.OPENING)  # from before this year
    book(db, ("9000", 5_000), ("3110", -5_000))
    book(db, ("3200", 7_000), ("6450", 9_000), ("9000", -16_000))

    cover, files = cover_and_files(db, tmp_path)

    owner_codes = {owner.name: (owner.capital_code, owner.draws_code) for owner in owner_accounts.all_owners(db)}
    assert owner_codes == {"Ann": ("3100", "3200"), "Bo": ("3110", "3210")}
    assert rows_of(files, tax_files.OWNER_PAY)[1:5] == [
        ["Ann", "60%", "70.00", "0.00"],
        ["Bo", "40%", "0.00", "50.00"],
        ["Total", "", "70.00", "50.00"],
        ["Wages and salaries in the books, everyone together", "", "90.00", ""],
    ]
    assert listed_files(cover)[:3] == ["trial-balance.csv", "balance-sheet.csv", tax_files.OWNER_PAY]
    assert tax_files.SCHEDULE_C not in files


def test_a_partnership_keeps_the_package_it_had(new_business, tmp_path):  # noqa: F811
    db = new_business
    own(db, START, Ann=40, Bo=30, Cy=20, Di=10)
    files_as(db, "llc", "partnership")
    earn(db, JUNE, 10_000)

    cover, files = cover_and_files(db, tmp_path)

    assert rows_of(files, year_end.PARTNER_SHARES)[1:] == [
        ["Ann", "40%", "40.00"],
        ["Bo", "30%", "30.00"],
        ["Cy", "20%", "20.00"],
        ["Di", "10%", "10.00"],
        ["Total", "", "100.00"],
    ]
    assert listed_files(cover)[:2] == ["profit-and-loss.csv", "balance-sheet.csv"]
    assert not {tax_files.SCHEDULE_C, tax_files.OWNER_PAY} & set(files)


def test_a_platform_the_business_never_used_is_left_out(new_business, tmp_path):  # noqa: F811
    db = new_business
    features.switch(db, get_user(db, "test-approver"), "whatnot", on=False)

    cover, files = cover_and_files(db, tmp_path)

    assert "eBay income, to check" in cover and "Whatnot" not in cover
    assert "Whatnot" not in files["platform-sales.csv"].decode()
