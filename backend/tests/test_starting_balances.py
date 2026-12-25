"""Starting the books from another program or from nothing (#589). Every file is made up here. No help page shows the
exact rows QuickBooks and Xero export, so these follow what their pages and other importers describe."""

import io
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier

import pytest
from conftest import account_id, get_user, sign_in
from openpyxl import Workbook

from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.imports import balance_list
from cardlot.models import Account, Card, CardStatus, EntrySource
from cardlot.services import go_live, ledger, reports, starting_balances, statements
from cardlot.services.starting_balances import StartLine

DAY = date(2026, 11, 30)


def workbook(rows) -> bytes:
    book = Workbook()
    for row in rows:
        book.active.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


QUICKBOOKS_ONLINE = workbook(
    [
        ["TEST Cards Inc"],
        ["Trial Balance"],
        ["As of November 30, 2026"],
        [],
        [None, "Debit", "Credit"],
        ["1000 Checking", 5000, None],
        ["1200 Inventory Asset", 2423, None],
        ["2100 TEST Credit Card", None, 310.25],
        ["3000 Opening Balance Equity", None, 6000],
        ["4000 Sales", None, 1800],
        ["6000 Expenses:6010 Rent", "687.25", None],
        ["TOTAL", 8110.25, 8110.25],
        ["Monday, December 1, 2026 10:33 AM GMT-05:00 - Accrual Basis"],
    ]
)
QUICKBOOKS_DESKTOP = workbook(  # empty columns between, and a level of accounts further to the right
    [
        [None, None, None, "Nov 30, 26", None, None],
        [None, None, None, "Debit", None, "Credit"],
        ["1000 · Checking", None, None, 5000, None, None],
        ["1200 · Inventory Asset", None, None, 2423, None, None],
        [None, "2100 · TEST Credit Card", None, None, None, 310.25],
        ["3000 · Opening Balance Equity", None, None, None, None, 6000],
        ["4000 · Sales", None, None, None, None, 1800],
        [None, "6010 · Rent", None, 687.25, None, None],
        ["TOTAL", None, None, 8110.25, None, 8110.25],
    ]
)
XERO = workbook(
    [
        ["Trial Balance"],
        ["TEST Cards Inc"],
        ["As at 30 November 2026"],
        [],
        [
            "Account Code",
            "Account",
            "Account Type",
            "Debit - Year to date",
            "Debit",
            "Credit",
            "YTD Debit",
            "YTD Credit",
        ],
        [None, "Checking", "Bank", None, 100, None, 5000, None],
        ["630", "Inventory Asset", "Current Asset", None, None, None, 2423, None],
        ["830", "TEST Credit Card", "Current Liability", None, None, 20, None, 310.25],
        ["970", "Opening Balance Equity", "Equity", None, None, None, None, 6000],
        ["200", "Sales", "Revenue", None, None, 80, None, 1800],
        ["469", "Rent", "Expense", None, None, None, 687.25, None],
        [None, "Total", None, None, 100, 100, 8110.25, 8110.25],
    ]
)
MESSY_SHEET = (
    b"MY CARD BUSINESS,,,\n,,,\nwhat I had end of nov,,,11/30/2026\n,,,\nAccount,notes,Type,Balance\n"
    b'Checking,,Bank,"$5,000.00"\nInventory Asset,boxes too,Other Current Assets,"2,423"\n,,,\n'
    b"TEST Credit Card,pay by the 15th,Credit Card,310.25\nOpening Balance Equity,,Equity,$6000\n"
    b"Sales,,Income,1800.00\nRent,,Expenses,687.25 \nTOTAL,,,n/a\n"
)
LAYOUTS = {
    "QuickBooks Online": (QUICKBOOKS_ONLINE, "tb.xlsx"),
    "QuickBooks Desktop": (QUICKBOOKS_DESKTOP, "tb.xlsx"),
    "Xero": (XERO, "tb.xlsx"),
    "a messy spreadsheet": (MESSY_SHEET, "books.csv"),
}


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def lines_of(session, suggestions, types=None):
    """As the screen sends them, with ``types`` picked for the rows it had to ask about."""
    lines = []
    for each in suggestions:
        new_type = each.new_type or (types or {}).get(each.row.name, "")
        kind = session.get(Account, each.account_id).kind if each.account_id else None
        kind = kind or starting_balances.KIND_BY_XERO_TYPE[new_type]
        turn = -1 if not each.row.side_known and kind in reports.CREDIT_NATURE_KINDS else 1
        amount = each.row.amount_cents * turn
        lines.append(
            StartLine(
                debit_cents=max(amount, 0),
                credit_cents=max(-amount, 0),
                account_id=each.account_id,
                new_name="" if each.account_id else each.row.name,
                new_type=new_type,
                new_code=each.row.number,
            )
        )
    return lines


TYPES = {"Checking": "Bank", "TEST Credit Card": "Current Liability", "Opening Balance Equity": "Equity"}
TYPES |= {"Rent": "Expense"}


@pytest.mark.parametrize("layout", LAYOUTS)
def test_every_layout_gives_the_same_books(session, approver, layout):
    balances = balance_list.read(*LAYOUTS[layout])
    assert balances.as_of == DAY and balances.warnings == []
    assert {row.name for row in balances.rows} == {*TYPES, "Inventory Asset", "Sales"}

    lines = lines_of(session, starting_balances.suggest(session, balances.rows), TYPES)
    starting_balances.start(session, approver, DAY, lines, rest_to_owners=False)

    net = reports.net_by_account(session, None, DAY)
    booked = {session.get(Account, each).name: cents for each, cents in net.items() if cents}
    assert booked == {
        "Checking": 500_000,
        "Card Inventory": 242_300,
        "TEST Credit Card": -31_025,
        "Opening Balance Equity": -600_000,
        "Sale of Goods": -180_000,
        "Rent": 68_725,
    }
    # The months before the start stay part of the year's profit.
    assert reports.net_profit_cents(session, date(2026, 1, 1), date(2026, 12, 31)) == 180_000 - 68_725


@pytest.mark.parametrize(
    "text, words",
    [
        ("Date,What,In,Out\n1/3/2026,sold card,45,\n1/4/2026,stamps,,9\n", "day by day"),
        ("1/3/2026,sold card,45\n1/4/2026,stamps,9\n", "day by day"),
        ("Date,Transaction Type,Account,Debit,Credit\n1/3/2026,Journal,Checking,45,\n", "day by day"),
        ("Dear customer,\nthank you\n", "no list of accounts"),
        ("Account,Debit,Credit,Debit,Credit\nChecking,1,,2,\nLoan,,1,,2\n", "more than one day"),
        ("Account,Debit,Credit\nChecking,about 50,\nLoan,,50\n", "row 2: 'about 50' is not an amount"),
        ("Account,Debit,Credit\nChecking,50,\n,,50\n", "row 3: an amount without an account"),
    ],
)
def test_what_is_not_a_list_of_balances_says_why(text, words):
    with pytest.raises(ImportRefused, match=words):
        balance_list.read(text.encode(), "test.csv")


def test_two_typed_columns_without_headings():
    balances = balance_list.read(b"My stuff\nBank,500\nCash box,$20\nI owe Sam,-520\n", "test.csv")
    assert [(row.name, row.amount_cents, row.side_known) for row in balances.rows] == [
        ("Bank", 50_000, True),
        ("Cash box", 2_000, True),
        ("I owe Sam", -52_000, True),
    ]


def test_a_total_that_does_not_match_the_rows_is_said():
    balances = balance_list.read(b"Account,Debit,Credit\nChecking,50,\nLoan,,50\nTotal,75,75\n", "test.csv")
    assert "own total is $75.00" in balances.warnings[0] and "$50.00" in balances.warnings[0]


def test_a_plain_list_says_which_money_it_left_out():
    text = b"Account,Balance\nChecking,1000\nSavings,300\n,500\nTotal Wine card,200\nTotal,2000\n"
    found = balance_list.read(text, "plain.csv")
    assert [row.name for row in found.rows] == ["Checking", "Savings"]
    assert found.warnings == [
        "Row 4, $500.00, has no name and was left out.",
        "Row 5, Total Wine card, $200.00, looks like a total and was left out.",
    ]


def test_two_rows_never_land_in_one_account_unasked(session):
    balances = balance_list.read(b"Account,Balance\nInventory,50\nInventory Asset,70\n", "test.csv")
    first, second = starting_balances.suggest(session, balances.rows)
    assert first.account_id == account_id(session, "1290") and (second.account_id, second.new_type) == (None, "")


def test_nothing_is_booked_when_it_does_not_balance_or_an_account_is_unknown(session, approver):
    bank = account_id(session, "1280")
    with pytest.raises(BookkeepingError, match="debits are .50.00 more"):
        starting_balances.start(session, approver, DAY, [StartLine(5_000, account_id=bank)], rest_to_owners=False)
    lines = [StartLine(5_000, account_id=bank), StartLine(credit_cents=5_000, new_name="TEST What is this")]
    with pytest.raises(BookkeepingError, match="Say which account 'TEST What is this'"):
        starting_balances.start(session, approver, DAY, lines, rest_to_owners=False)
    assert ledger.starting_entry(session) is None


def test_a_business_without_books_starts_balanced_and_can_undo(session, approver):
    """The Texas couple of #442: Cash App, a cash box and the cards they had."""
    session.add(Card(serial="CL-000001", description="TEST card", cost_cents=78_250, status=CardStatus.HOLD))
    session.flush()
    cards = starting_balances.status(session).cards_cost_cents
    assert cards == 78_250
    lines = [
        StartLine(21_540, new_name="TEST Cash App", new_type="Bank"),
        StartLine(60_000, account_id=account_id(session, "1280")),
        StartLine(cards, account_id=account_id(session, "1290")),
    ]
    starting_balances.start(session, approver, date(2026, 10, 31), lines, rest_to_owners=True)

    net = reports.net_by_account(session, None, DAY)
    assert net[account_id(session, starting_balances.OWNERS_ACCOUNT)] == -(21_540 + 60_000 + 78_250)
    started = starting_balances.status(session)
    assert started.inventory.difference_cents == 0 and started.cards_cost_cents == 0
    assert statements.balance_sheet(session, DAY)

    starting_balances.undo(session, approver)
    assert not any(reports.net_by_account(session, None, DAY).values())
    assert starting_balances.status(session).why_not == ""


def test_what_happened_before_the_start_is_never_counted_twice(session, approver, book):
    line = [StartLine(5_000, account_id=account_id(session, "1280"))]
    book(date(2026, 11, 3), "1280", "4000", 700, title="TEST early sale")
    with pytest.raises(BookkeepingError, match="'TEST early sale' of November 3, 2026"):
        starting_balances.start(session, approver, DAY, line, rest_to_owners=True)
    starting_balances.start(session, approver, date(2026, 11, 2), line, rest_to_owners=True)

    amounts = [
        ledger.LineInput(account_id(session, "1280"), debit_cents=100),
        ledger.LineInput(account_id(session, "4000"), credit_cents=100),
    ]
    sale = {"reference": "TEST sale", "source": EntrySource.SALE, "lines": amounts}
    with pytest.raises(BookkeepingError, match="The books start after November 2, 2026"):
        ledger.create_draft(session, approver, entry_date=date(2026, 11, 2), **sale)
    assert ledger.create_draft(session, approver, entry_date=date(2026, 11, 3), **sale).id

    with pytest.raises(BookkeepingError, match="already have their starting balances"):
        starting_balances.start(session, approver, date(2026, 11, 1), line, rest_to_owners=True)
    with pytest.raises(ImportRefused, match="count that money twice"):
        go_live.import_xero_journals(session, approver, [])


def test_only_the_approver_starts_the_books(session):
    with pytest.raises(BookkeepingError, match="Only the approver"):
        starting_balances.start(session, get_user(session, "test-partner"), DAY, [], rest_to_owners=True)


def test_two_starts_at_the_same_moment_save_once(client, monkeypatch):
    headers = sign_in(client, "test-approver")
    accounts = client.get("/api/bookkeeping/accounts", headers=headers).json()
    has, owes = (next(each["id"] for each in accounts if each["kind"] == kind) for kind in ("asset", "liability"))
    new = {"new_name": "", "new_type": "", "new_code": ""}
    lines = [
        {"debit_cents": 100_00, "credit_cents": 0, "account_id": has, **new},
        {"debit_cents": 0, "credit_cents": 100_00, "account_id": owes, **new},
    ]
    body = {"balance_date": "2026-11-30", "lines": lines, "rest_to_owners": False}
    both_ready, real_start = Barrier(2), starting_balances.start

    def start_together(*args, **kwargs):
        both_ready.wait(timeout=10)
        return real_start(*args, **kwargs)

    monkeypatch.setattr(starting_balances, "start", start_together)
    with ThreadPoolExecutor(2) as pool:
        sent = [
            pool.submit(client.post, "/api/bookkeeping/starting-balances", headers=headers, json=body) for _ in range(2)
        ]
        assert sorted(each.result().status_code for each in sent) == [201, 400]
