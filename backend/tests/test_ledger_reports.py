"""Account Transactions and the Journal Report (synthetic figures)."""

from datetime import date

import pytest
from conftest import BANK, account_id, get_user, sign_in

from cardlot.errors import BookkeepingError, NotFound
from cardlot.services import ledger, ledger_reports, report_files, statements
from cardlot.services.report_files import FileFormat

DECEMBER = (date(2026, 12, 1), date(2026, 12, 31))


def test_one_account_with_its_opening_and_running_balance(session, books):
    (bank,) = ledger_reports.account_activity(session, [account_id(session, BANK)], *DECEMBER)
    assert bank.opening_balance_cents == 40000
    assert [row.running_balance_cents for row in bank.rows] == [90000, 45000, 36000]
    assert bank.rows[0].related_accounts == ("4000 Sale of Goods",)
    assert (bank.debit_cents, bank.credit_cents, bank.closing_balance_cents) == (50000, 54000, 36000)


def test_every_account_adds_up_to_the_profit_and_loss(session, books):
    activities = {item.label: item for item in ledger_reports.account_activity(session, [], *DECEMBER)}
    assert "Venmo" not in activities  # nothing booked
    cost = activities["5000 Cost of Goods Sold"]
    assert (cost.debit_cents,) == statements.profit_and_loss(session, *DECEMBER).amounts("Total Cost of Goods Sold")


def test_daily_balances_carry_over_quiet_days(session, books):
    days = (date(2026, 12, 4), date(2026, 12, 8))
    balances = ledger_reports.daily_balances(session, account_id(session, BANK), *days)
    assert [day.day for day, _ in balances] == [4, 5, 6, 7, 8]
    assert [balance for _, balance in balances] == [40000, 90000, 45000, 36000, 36000]


def test_journals_come_newest_first_and_drafts_stay_out(session, books):
    ledger.create_draft(
        session,
        get_user(session, "test-partner"),
        entry_date=date(2026, 12, 20),
        reference="TEST draft",
        source=ledger.EntrySource.MANUAL,
        lines=[
            ledger.LineInput(account_id(session, "6000"), debit_cents=1),
            ledger.LineInput(account_id(session, BANK), credit_cents=1),
        ],
    )
    found = ledger_reports.journals(session, *DECEMBER)
    assert [journal.entry.entry_date.day for journal in found] == [7, 6, 5, 5]


def test_wrong_dates_and_accounts_are_refused(session):
    with pytest.raises(BookkeepingError, match="after the end"):
        ledger_reports.journals(session, DECEMBER[1], DECEMBER[0])
    with pytest.raises(NotFound):
        ledger_reports.account_activity(session, [99999], *DECEMBER)


def test_the_files_hold_the_totals(session, books):
    activities = ledger_reports.account_activity(session, [account_id(session, BANK)], *DECEMBER)
    transactions = report_files.write(report_files.activity_grid(activities, *DECEMBER), FileFormat.CSV).decode()
    assert "Total,,,,500.00,540.00,," in transactions and "Closing balance,,,,,,360.00," in transactions
    grid = report_files.journal_grid(ledger_reports.journals(session, *DECEMBER), *DECEMBER)
    assert "Total,,500.00,500.00" in report_files.write(grid, FileFormat.CSV).decode()
    assert report_files.write(grid, FileFormat.PDF).startswith(b"%PDF")


def test_over_http(client):
    headers = sign_in(client, "test-approver")
    accounts = {item["code"]: item["id"] for item in client.get("/api/bookkeeping/accounts", headers=headers).json()}
    lines = [
        {"account_id": accounts["6000"], "debit_cents": 500},
        {"account_id": accounts["1290"], "credit_cents": 500},
    ]
    entry = {"entry_date": "2026-12-05", "reference": "TEST entry", "lines": lines, "post_now": True}
    assert client.post("/api/bookkeeping/entries", json=entry, headers=headers).status_code == 200

    dates = {"date_from": "2026-12-01", "date_to": "2026-12-31"}
    reports = "/api/bookkeeping/reports"
    (journal,) = client.get(f"{reports}/journals", params=dates, headers=headers).json()
    assert (journal["reference"], journal["posted_by"], len(journal["lines"])) == ("TEST entry", "test-approver", 2)
    both = client.get(f"{reports}/account-transactions", params=dates, headers=headers).json()
    assert [item["label"] for item in both] == ["1290 Card Inventory", "6000 Advertising"]
    one = {**dates, "account_id": accounts["6000"]}
    (single,) = client.get(f"{reports}/account-transactions", params=one, headers=headers).json()
    assert single["closing_balance_cents"] == 500
    (day,) = client.get(f"{reports}/daily-balances", params={**one, "date_from": "2026-12-31"}, headers=headers).json()
    assert day == {"day": "2026-12-31", "balance_cents": 500}
    download = client.get(f"{reports}/journals", params={**dates, "format": "xlsx"}, headers=headers)
    assert 'filename="journal-report.xlsx"' in download.headers["content-disposition"]
