"""Every past entry from QuickBooks' Journal report (#432, part 3). Every file is made up here. No help page shows the
exact rows, so these follow the columns that other importers ask for."""

import json
from datetime import date

import pytest
from conftest import account_id, account_ids, get_user, sign_in
from sqlalchemy import select
from test_ebay_payouts import CASE_1
from test_starting_balances import workbook

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.imports import quickbooks_journal
from cardlot.models import HISTORY_SOURCES, EntryStatus, JournalEntry
from cardlot.services import ebay_payouts, go_live, ledger, quickbooks_history, starting_balances, statements
from cardlot.services.starting_balances import StartLine

URL = "/api/bookkeeping/quickbooks-history"
ONLINE_HEADINGS = [None, "Date", "Transaction Type", "Num", "Name", "Memo/Description", "Account", "Debit", "Credit"]
ONLINE_ROWS = [
    ["TEST Cards Inc"],
    ["Journal"],
    ["January - March 2026"],
    [],
    ONLINE_HEADINGS,
    [None, "01/05/2026", "Deposit", None, None, "TEST start", "Checking", 5000, None],
    [None, None, None, None, None, "TEST start", "Opening Balance Equity", None, 5000],
    [None, None, None, None, None, None, None, 5000, 5000],
    [],
    [None, "02/01/2026", "Expense", "12", "TEST Landlord", "TEST February", "Expenses:Rent", "687.25", None],
    [None, None, None, None, None, None, "Checking", None, "687.25"],
    [None, None, None, None, None, None, None, "$687.25", "$687.25"],
    [None, "02/14/2026", "Check", "13", None, "Voided", "Checking", None, 0],
    [None, None, None, None, None, None, "Expenses:Rent", 0, None],
    [None, None, None, None, None, None, None, 0, 0],
    ["TOTAL", None, None, None, None, None, None, "5,687.25", "5,687.25"],
    ["Friday, April 3, 2026 10:33 AM GMT-04:00"],
]
DESKTOP_ROWS = [
    [None, "Trans #", "Type", "Date", "Num", "Name", "Memo", "Account", "Debit", "Credit"],
    [None, 1, "Deposit", date(2026, 1, 5), None, None, "TEST start", "1000 · Checking", 5000, None],
    [None, None, None, None, None, None, "TEST start", "3000 · Opening Balance Equity", None, 5000],
    [None, None, None, None, None, None, None, None, 5000, 5000],
    [None, 2, "Check", date(2026, 2, 1), "12", "TEST Landlord", "TEST February", "6010 · Rent", 687.25, None],
    [None, 2, "Check", date(2026, 2, 1), "12", "TEST Landlord", None, "1000 · Checking", None, 687.25],
    ["TOTAL", None, None, None, None, None, None, None, 5687.25, 5687.25],
]


def read(rows):
    return quickbooks_journal.read(workbook(rows), "test.xlsx")


@pytest.mark.parametrize("rows", [ONLINE_ROWS, DESKTOP_ROWS])
def test_online_and_desktop_read_the_same(rows):
    journal = read(rows)
    assert [(entry.day, entry.document, entry.name) for entry in journal.entries] == [
        (date(2026, 1, 5), "", ""),
        (date(2026, 2, 1), "12", "TEST Landlord"),
    ]
    rent = journal.entries[1].lines
    assert [(line.debit_cents, line.credit_cents, line.memo) for line in rent] == [
        (68725, 0, "TEST February"),
        (0, 68725, "TEST Landlord"),
    ]
    assert [(each.name, each.amount_cents) for each in journal.accounts] == [
        ("Checking", 431275),
        ("Opening Balance Equity", -500000),
        ("Rent", 68725),
    ]


def test_columns_in_another_order_a_date_on_every_row_and_no_totals():
    journal = read(
        [
            ["Credit", "Account", "Account #", "Account type", "Debit", "Date"],
            [None, "TEST Bank", "1000", "Bank", 40, "13/02/2026"],
            [40, "TEST Sales", "4000", "Income", None, "13/02/2026"],
            [None, "TEST Bank", "1000", "Bank", -5, "01/03/2026"],
            [-5, "TEST Sales", "4000", "Income", None, "01/03/2026"],
        ]
    )
    assert [entry.day for entry in journal.entries] == [date(2026, 2, 13), date(2026, 3, 1)]
    assert [(each.number, each.type_name, each.amount_cents) for each in journal.accounts] == [
        ("1000", "Bank", 3500),
        ("4000", "Income", -3500),
    ]
    assert [(line.debit_cents, line.credit_cents) for line in journal.entries[1].lines] == [(0, 500), (500, 0)]


@pytest.mark.parametrize(
    ("place", "column", "value", "why"),
    [
        (6, 8, 4999, "does not balance|add up to"),
        (7, 7, 4000, "without an account"),
        (6, 6, None, "without an account"),
        (5, 1, "someday", "is not a date"),
        (5, 7, "lots", "is not an amount"),
        (4, 7, "Dollars", "is not a Journal report"),
        (15, 7, 9999, "without an account"),
    ],
)
def test_a_file_that_does_not_add_up_is_refused(place, column, value, why):
    rows = [list(row) for row in ONLINE_ROWS]
    rows[place][column] = value
    with pytest.raises(ImportRefused, match=why):
        read(rows)


def test_an_unbalanced_entry_without_totals_is_refused():
    rows = [ONLINE_HEADINGS, [None, "01/05/2026", None, None, None, None, "Checking", 5, None]]
    with pytest.raises(ImportRefused, match="does not balance"):
        read(rows)


def goes_to(session, rows=ONLINE_ROWS):
    """Each account of the file as the person picks it: the bank and the owners' money are new, the rent is ours."""
    found = quickbooks_history.preview(session, get_user(session, "test-approver"), workbook(rows), "test.xlsx")
    new_types = {"Checking": "Bank", "Opening Balance Equity": "Equity"}
    return {
        each.row.row: StartLine(account_id=each.account_id)
        if each.account_id
        else StartLine(new_name=each.row.name, new_type=new_types[each.row.name])
        if each.row.name in new_types
        else StartLine(account_id=account_id(session, "6300"))
        for each in found.accounts
    }


def bring_in(session, rows=ONLINE_ROWS, chosen=None, files_dir=None):
    approver = get_user(session, "test-approver")
    chosen = goes_to(session, rows) if chosen is None else chosen
    return quickbooks_history.save(session, approver, workbook(rows), "test.xlsx", chosen, files_dir)


def test_the_history_comes_in_locked_and_shows_in_the_reports(session, tmp_path):
    done = bring_in(session, files_dir=tmp_path)
    assert (done.entries, done.first_day, done.last_day) == (2, date(2026, 1, 5), date(2026, 2, 1))
    entries = session.scalars(select(JournalEntry).where(JournalEntry.source.in_(HISTORY_SOURCES))).all()
    assert [entry.reference for entry in entries] == ["QuickBooks Deposit", "QuickBooks Expense 12: TEST Landlord"]
    assert {entry.status for entry in entries} == {EntryStatus.LOCKED}
    assert len(list((tmp_path / "uploads").iterdir())) == 1
    rows = statements.trial_balance(session, date(2026, 12, 31)).rows
    amounts = {row.label: row.amounts for row in rows if row.account_id}
    assert amounts["Checking"] == (431275, None)
    assert amounts["Opening Balance Equity"] == (None, 500000)
    with pytest.raises(BookkeepingError, match="came over from another program"):
        ledger.reverse_entry(session, get_user(session, "test-approver"), entries[0], date(2026, 3, 1))


def test_nothing_comes_in_twice_and_the_next_months_do(session):
    chosen = goes_to(session)
    bring_in(session, chosen=chosen)
    with pytest.raises(ImportRefused, match="is in already"):
        bring_in(session, chosen=chosen)
    later = [ONLINE_HEADINGS, *([None, "04/01/2026", *row[2:]] if row[1] else row for row in ONLINE_ROWS[9:12])]
    assert bring_in(session, later).entries == 1


def test_history_and_starting_balances_never_go_together(session):
    approver = get_user(session, "test-approver")
    chosen = goes_to(session)
    lines = [StartLine(500, 0, account_id(session, "1290")), StartLine(0, 500, account_id(session, "4000"))]
    starting_balances.start(session, approver, date(2026, 11, 30), lines, rest_to_owners=False)
    with pytest.raises(ImportRefused, match="count that money twice"):
        bring_in(session, chosen=chosen)
    starting_balances.undo(session, approver)
    bring_in(session, chosen=chosen)
    assert "whole history" in starting_balances.status(session).why_not
    with pytest.raises(ImportRefused, match="from QuickBooks"):
        go_live.import_xero_journals(session, approver, [])


def test_an_ebay_payout_in_the_history_is_not_booked_again(session):
    (ref,) = ebay_payouts.payout_refs(CASE_1)
    rows = [[f"EBAY PAYOUT {ref}" if cell == "TEST start" else cell for cell in row] for row in ONLINE_ROWS]
    bring_in(session, rows)
    with pytest.raises(ImportRefused, match="already in the history"):
        ebay_payouts.import_ebay_file(session, get_user(session, "test-approver"), CASE_1, "test.csv")


def test_an_account_nobody_placed_stops_it(session):
    with pytest.raises(ImportRefused, match="Say where Checking, Opening Balance Equity, Expenses:Rent goes"):
        bring_in(session, chosen={})


def test_the_whole_way_over_the_screen(client):
    headers = sign_in(client, "test-approver")
    file = {"file": ("test.xlsx", workbook(ONLINE_ROWS))}
    preview = client.post(f"{URL}/preview", files=file, headers=headers).json()
    assert (preview["entries"], preview["first_day"], preview["last_day"]) == (2, "2026-01-05", "2026-02-01")
    ours = account_ids(client, headers)["1290"]
    chosen = json.dumps([{"row": each["row"], "account_id": ours} for each in preview["accounts"]])
    assert client.post(URL, files=file, data={"goes_to": "?"}, headers=headers).status_code == 400
    answer = client.post(URL, files=file, data={"goes_to": chosen}, headers=headers)
    assert (answer.status_code, answer.json()["entries"]) == (201, 2)
    assert client.get("/api/bookkeeping/setup", headers=headers).json()["quickbooks_history_entries"] == 2
    accountant = sign_in(client, "test-accountant")
    assert client.post(f"{URL}/preview", files=file, headers=accountant).status_code == 403
