"""Profit and Loss, Balance Sheet and Trial Balance laid out like Xero's, and their files (synthetic figures)."""

import io
from datetime import date

import pytest
from conftest import account_id, get_user, sign_in
from openpyxl import load_workbook

from cardlot.errors import BookkeepingError
from cardlot.services import manual_journals, report_files, statements
from cardlot.services.ledger import LineInput
from cardlot.services.report_files import FileFormat
from cardlot.services.statements import CompareBy, RowKind

BANK = "JLJCARDLOT LLC"
LAST_DAY = date(2026, 12, 31)


@pytest.fixture
def book(session):
    """Posts a two-line journal: ``book(day, debit account, credit account, cents)``."""

    def post(day, debit, credit, cents, title="TEST"):
        lines = [
            LineInput(account_id(session, debit), debit_cents=cents, description=title),
            LineInput(account_id(session, credit), credit_cents=cents, description=title),
        ]
        user = get_user(session, "test-approver")
        manual_journals.create_journal(session, user, entry_date=day, reference=title, lines=lines, post_now=True)

    return post


@pytest.fixture
def books(book):
    """Two years: $100 profit in 2025; in 2026 a $300 sale in November and a $500 one in December, with costs."""
    book(date(2025, 6, 1), BANK, "4000", 10000)
    book(date(2026, 11, 10), BANK, "4000", 30000)
    book(date(2026, 11, 10), "5000", "1290", 12000)
    book(date(2026, 12, 5), BANK, "4000", 50000)
    book(date(2026, 12, 5), "5000", "1290", 20000)
    book(date(2026, 12, 6), "6000", BANK, 45000)
    book(date(2026, 12, 7), "1500", BANK, 9000)


def test_profit_and_loss_reads_like_xeros(session, books):
    statement = statements.profit_and_loss(session, date(2026, 12, 1), LAST_DAY, compare=1)
    assert [column.label for column in statement.columns] == ["Dec 2026", "Nov 2026"]
    assert [(row.label, row.amounts) for row in statement.rows if row.kind != RowKind.ACCOUNT] == [
        ("Income", ()),
        ("Total Income", (50000, 30000)),
        ("Cost of Goods Sold", ()),
        ("Total Cost of Goods Sold", (20000, 12000)),
        ("Gross Profit", (30000, 18000)),
        ("Operating Expenses", ()),
        ("Total Operating Expenses", (45000, 0)),
        ("Operating Income", (-15000, 18000)),
        ("Net Income", (-15000, 18000)),
    ]


def test_other_income_comes_after_operating_income(session, books, book):
    book(date(2026, 12, 8), BANK, "7000", 700)
    statement = statements.profit_and_loss(session, date(2026, 12, 1), LAST_DAY)
    labels = [row.label for row in statement.rows]
    assert labels.index("Operating Income") < labels.index("Other Income") < labels.index("Net Income")
    assert statement.amounts("Total Income") == (50000,) and statement.amounts("Net Income") == (-14300,)


def test_balance_sheet_balances_and_carries_earlier_profit(session, books):
    statement = statements.balance_sheet(session, LAST_DAY, compare=1, by=CompareBy.YEAR)
    assert statement.amounts("Total Cash and Cash Equivalents") == (90000 - 54000, 10000)
    assert statement.amounts("Total Fixed Assets") == (9000, 0)
    assert statement.amounts("Retained Earnings") == (10000, 0)
    assert statement.amounts("Current Year Earnings") == (80000 - 32000 - 45000, 10000)
    assert statement.amounts("Total Assets") == statement.amounts("Total Liabilities and Equity")
    assert "Out of balance" not in [row.label for row in statement.rows]


def test_trial_balance_starts_income_again_each_year(session, books):
    statement = statements.trial_balance(session, LAST_DAY)
    assert [column.label for column in statement.columns] == ["Debit", "Credit"]
    assert statement.amounts("Sale of Goods") == (None, 80000)
    assert statement.amounts("Retained Earnings") == (None, 10000)
    debits, credits = statement.amounts("Total")
    assert debits == credits > 0


def test_accounts_with_nothing_booked_are_left_out(session, books):
    statement = statements.trial_balance(session, LAST_DAY)
    assert "Venmo" not in [row.label for row in statement.rows]


@pytest.mark.parametrize(
    ("first", "last", "by", "earlier"),
    [
        (date(2026, 3, 1), date(2026, 3, 31), CompareBy.MONTH, "Feb 2026"),
        (date(2026, 1, 1), date(2026, 1, 31), CompareBy.MONTH, "Dec 2025"),
        (date(2026, 12, 1), date(2026, 12, 21), CompareBy.MONTH, "Nov 1 to Nov 21, 2026"),
        (date(2026, 10, 1), date(2026, 12, 31), CompareBy.QUARTER, "Jul 1 to Sep 30, 2026"),
        (date(2026, 1, 1), date(2026, 12, 31), CompareBy.YEAR, "2025"),
        (date(2028, 2, 1), date(2028, 2, 29), CompareBy.YEAR, "Feb 2027"),
    ],
)
def test_the_period_before(session, first, last, by, earlier):
    assert statements.profit_and_loss(session, first, last, compare=1, by=by).columns[1].label == earlier


def test_impossible_dates_and_too_many_periods_are_refused(session):
    with pytest.raises(BookkeepingError, match="after the end"):
        statements.profit_and_loss(session, LAST_DAY, date(2026, 1, 1))
    with pytest.raises(BookkeepingError, match="at most"):
        statements.balance_sheet(session, LAST_DAY, compare=13)
    with pytest.raises(BookkeepingError, match="2000 or later"):  # a year half typed
        statements.trial_balance(session, date(2, 12, 31))


def test_excel_has_numbers_and_the_pdf_and_csv_open(session, books):
    grid = report_files.statement_grid(statements.profit_and_loss(session, date(2026, 12, 1), LAST_DAY))
    sheet = load_workbook(io.BytesIO(report_files.write(grid, FileFormat.XLSX))).active
    amounts = {row[1]: row[2] for row in sheet.iter_rows(values_only=True)}
    assert amounts["Net Income"] == -150 and amounts["Sale of Goods"] == 500
    assert report_files.write(grid, FileFormat.PDF).startswith(b"%PDF")
    assert ",Net Income,-150.00" in report_files.write(grid, FileFormat.CSV).decode()


def test_text_that_looks_like_a_formula_stays_text():
    grid = report_files.Grid("TEST", "", [report_files.GridColumn("A", 10)], [report_files.GridRow(("=1+1",))])
    cell = load_workbook(io.BytesIO(report_files.write(grid, FileFormat.XLSX))).active["A6"]
    assert (cell.value, cell.data_type) == ("=1+1", "s")


@pytest.mark.parametrize("file_format", ["pdf", "xlsx", "csv"])
def test_downloads_over_http(client, file_format):
    headers = sign_in(client, "test-approver")
    for key, dates in (
        ("profit-and-loss", {"date_from": "2026-01-01", "date_to": "2026-12-31"}),
        ("balance-sheet", {"as_of": "2026-12-31", "compare": 2}),
        ("trial-balance", {"as_of": "2026-12-31"}),
    ):
        response = client.get(
            f"/api/bookkeeping/reports/{key}", params={**dates, "format": file_format}, headers=headers
        )
        assert response.status_code == 200 and response.content
        assert f'filename="{key}.{file_format}"' in response.headers["content-disposition"]
