"""Pay runs (#434): the totals a payroll company worked out. All amounts are made up."""

import csv
import io
import zipfile
from datetime import date

import pytest
from conftest import BANK, get_user, lines_by_account, sign_in
from sqlalchemy import delete, select

from cardlot.errors import BookkeepingError, ImportRefused, PermissionDenied
from cardlot.imports.pay_run import PayRunTotals, read_pay_runs
from cardlot.models import Account, FeedLine, JournalEntry, PayRun
from cardlot.services import chart_admin, features, feeds, pay_runs, year_end
from cardlot.services.accounts import PaymentMethod
from cardlot.services.ledger import reverse_entry
from cardlot.services.pay_runs import Totals

DAY = date(2026, 11, 20)
RUN = Totals(gross_cents=120_000, held_back_cents=18_000, employer_tax_cents=9_180)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def log(session, user, totals=RUN, **more):
    more = {"paid_on": DAY, "payment_method": PaymentMethod.BANK, "post_now": True} | more
    return pay_runs.log(session, user, totals, **more)


def test_it_books_to_the_cent_and_each_bank_line_matches(session, approver):
    run = log(session, approver, taxes_on=date(2026, 11, 23))
    assert lines_by_account(run.entry) == {"6450": 102_000, BANK: -102_000}
    assert lines_by_account(run.taxes_entry) == {"6450": 18_000, "6360": 9_180, BANK: -27_180}
    assert run.taxes_entry.entry_date == date(2026, 11, 23)
    bank = session.scalar(select(Account).where(Account.name == BANK))
    for entry, cents in ((run.entry, -102_000), (run.taxes_entry, -27_180)):
        line = FeedLine(
            account_id=bank.id,
            line_date=entry.entry_date,
            description="TEST PAYROLL CO",
            amount_cents=cents,
            dedup_key=f"TEST {cents}",
        )
        session.add(line)
        session.flush()
        assert feeds.suggest(session, line).entry_ids == (entry.id,)
        feeds.match_line(session, approver, line, [entry.id])
    with pytest.raises(BookkeepingError, match="matched to a bank line"):
        pay_runs.undo(session, approver, run.id)


def test_one_withdrawal_is_one_entry(session, approver):
    run = log(session, approver, one_withdrawal=True)
    assert run.taxes_entry is None
    assert lines_by_account(run.entry) == {"6450": 120_000, "6360": 9_180, BANK: -129_180}


def test_undo_takes_back_both(session, approver):
    pay_runs.undo(session, approver, log(session, approver).id)
    assert session.scalars(select(PayRun)).all() == []
    entries = session.scalars(select(JournalEntry)).all()
    assert len(entries) == 4
    assert sum(line.debit_cents - line.credit_cents for e in entries for line in e.lines if line.account.code) == 0


def test_one_part_reversed_by_hand_leaves_the_other_to_undo(session, approver):
    run = log(session, approver, taxes_on=date(2026, 11, 24))
    taxes = run.taxes_entry
    reverse_entry(session, approver, run.entry, run.entry.entry_date)
    assert pay_runs.runs_between(session, run.entry.entry_date, run.entry.entry_date) == [run]
    assert pay_runs.half_reversed(run) and not pay_runs.counts(run)
    pay_runs.undo(session, approver, run.id)
    assert taxes.reversed_by_entry_id


def test_what_can_not_be_right_is_refused(session, approver):
    for totals in (Totals(0, 0, 0), Totals(100, 100, 0), Totals(100, -1, 0), Totals(100, 0, -1)):
        with pytest.raises(BookkeepingError):
            log(session, approver, totals)
    log(session, approver)
    with pytest.raises(BookkeepingError, match="logged already"):
        log(session, approver)
    with pytest.raises(PermissionDenied):
        log(session, get_user(session, "test-partner"), paid_on=date(2026, 12, 4))


def test_a_chart_without_the_accounts_gets_them(session, approver):
    session.execute(delete(Account).where(Account.code.in_(["6450", "6360"])))
    assert "6450" not in chart_admin.posting_rule_accounts(session)
    features.switch(session, approver, "workers", True)
    assert "6450" in chart_admin.posting_rule_accounts(session)
    assert chart_admin.missing_posting_rule_accounts(session) == []
    assert lines_by_account(log(session, approver).entry) == {"6450": 102_000, BANK: -102_000}


def test_the_package_has_the_totals_next_to_the_books(session, approver):
    def package():
        return zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, 2026, None)))

    assert "payroll.csv" not in package().namelist()
    log(session, approver, paid_on=date(2026, 11, 6))
    log(session, approver)
    log(session, approver, Totals(50_000, 5_000, 3_825), post_now=False)  # a draft isn't in the books
    rows = list(csv.reader(io.StringIO(package().read("payroll.csv").decode("utf-8-sig"))))
    assert rows[1] == ["2026-11-06", "1,200.00", "180.00", "1,020.00", "91.80"]
    assert rows[3] == ["Total", "2,400.00", "360.00", "2,040.00", "183.60"]
    assert rows[4] == ["In the books, everything", "2,400.00", "", "", "183.60"]


def test_the_totals_come_from_the_payroll_companys_file():
    file = (
        "TEST Payroll Co,,,,,,\n"
        "Employee,Check Date,Gross Pay,Employee Taxes,Health plan,Net Pay,Employer Taxes\n"
        "TEST Pine,11/20/2026,$800.00,100.00,20.00,680.00,61.20\n"
        "TEST Ash,11/20/2026,400.00,60.00,,340.00,30.60\n"
        'Total,,"1,200.00",160.00,20.00,"1,020.00",91.80\n'
        "TEST Pine,11/06/2026,800.00,120.00,,680.00,61.20\n"
    )
    assert read_pay_runs(file.encode(), "TEST.csv") == [
        PayRunTotals(DAY, 120_000, 18_000, 9_180),
        PayRunTotals(date(2026, 11, 6), 80_000, 12_000, 6_120),
    ]
    short = b"Name,Gross,Taxes withheld\nTEST Pine,800,120\n"
    assert read_pay_runs(short, "TEST.csv") == [PayRunTotals(None, 80_000, 12_000, None)]


@pytest.mark.parametrize(
    ("file", "says"),
    [
        (b"Name,Hours\nTEST Pine,40\n", "gross pay and net pay"),
        (b"Gross pay,Net pay\n,\n", "no pay in it"),
        (b"Gross pay,Net pay\n800,soon\n", "Row 2 has 'soon'"),
        (b"Pay date,Gross pay,Net pay\nlater,800,700\n", "Row 2 has pay without a date"),
    ],
)
def test_a_file_that_can_not_be_read_says_why(file, says):
    with pytest.raises(ImportRefused, match=says):
        read_pay_runs(file, "TEST.csv")


def test_over_the_api(client):
    owner = sign_in(client, "test-approver")
    path = "/api/workers/pay-runs"
    file = {"file": ("TEST.csv", b"Pay date,Gross pay,Net pay\n2026-11-20,1200,1020\n")}
    [read] = client.post(f"{path}/file", headers=owner, files=file).json()
    assert read == {"paid_on": "2026-11-20", "gross_cents": 120_000, "held_back_cents": 18_000} | {
        "employer_tax_cents": None
    }
    body = read | {"employer_tax_cents": 9_180, "payment_method": "bank"}
    made = client.post(path, headers=owner, json=body | {"post_now": True}).json()
    assert (made["net_cents"], made["taxes_on"], made["waits"]) == (102_000, "2026-11-20", False)
    client.post(path, headers=owner, json=body | {"paid_on": "2026-12-04"})
    seen = client.get(f"{path}?year=2026", headers=sign_in(client, "test-accountant")).json()
    assert ([run["waits"] for run in seen["runs"]], seen["total"]["gross_cents"]) == ([True, False], 120_000)
    assert client.delete(f"{path}/{made['id']}", headers=owner).json() == {"undone": True}
