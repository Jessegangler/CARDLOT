"""The files only some businesses get in the year-end package (#435): the Profit and Loss in the order of Schedule C for
someone who files on their own return, and what each owner took out and put in for a corporation.

Both are the books in another order. Nothing is left out, and what may not count for taxes is listed for the accountant
to decide on.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind, EntrySource, JournalEntry, JournalLine, PayRun
from ..money import fmt
from . import accounts as acct
from . import business, owner_accounts, owners, pay_runs, reports
from .report_files import Table
from .statements import OTHER_INCOME_TYPE

SCHEDULE_C = "schedule-c.csv"
OWNER_PAY = "owner-pay.csv"

# The 2026 form's lines that accounts go to, in its order: https://www.irs.gov/pub/irs-pdf/f1040sc.pdf
TO_DECIDE = "?"
LINES = {
    "1": "Gross receipts or sales",
    "2": "Returns and allowances",
    "4": "Cost of goods sold",
    "8": "Advertising",
    "9": "Car and truck expenses",
    "10": "Commissions and fees",
    "11": "Contract labor",
    "13": "Depreciation",
    "14": "Employee benefit programs",
    "15": "Insurance (other than health)",
    "16c": "Interest: other",
    "17": "Legal and professional services",
    "18": "Office expense, postage included",
    "19": "Pension and profit-sharing plans",
    "20a": "Rent: vehicles, machinery and equipment",
    "20b": "Rent: other business property",
    "21": "Repairs and maintenance",
    "22": "Supplies",
    "23": "Taxes and licenses",
    "24a": "Travel",
    "24b": "Meals",
    "25": "Utilities",
    "26": "Wages",
    "27b": "Other expenses",
    TO_DECIDE: "For your accountant to place (a minus lowers the profit)",
}
# What these add to the profit is shown; the other lines show what they take off.
ADDS_TO_PROFIT = ("1", TO_DECIDE)
# By the code our posting rules know an account by (``Account.books_as``). Any other goes by its kind: see _line_of.
LINE_BY_CODE = {
    "4300": "2",
    acct.SHIPPING_AND_POSTAGE: "18",
    acct.ADVERTISING: "8",
    acct.VEHICLE_EXPENSE: "9",
    acct.MERCHANT_FEES: "10",
    acct.EBAY_FEES: "10",
    acct.WHATNOT_FEES: "10",
    acct.PAYPAL_FEES: "10",
    acct.COMMISSIONS_PAID: "10",
    "6090": "11",
    "6120": "14",
    "6170": "15",
    "6200": "15",
    "6210": "15",
    "6220": "16c",
    "6290": "17",
    "6250": "18",
    "6270": "18",
    "6280": "18",
    "6260": "19",
    "6310": "20a",
    "6300": "20b",
    "6060": "21",
    "6320": "21",
    acct.EQUIPMENT_AND_TOOLS: "22",
    "6350": "22",
    "6351": "22",
    "6160": "23",
    "6360": "23",
    "6370": "23",
    "6380": "23",
    "6410": "24a",
    "6230": "24b",
    "6390": "25",
    "6430": "25",
    "6450": "26",
    "4200": TO_DECIDE,
    "6005": TO_DECIDE,
    acct.EBAY_HOLDS: TO_DECIDE,
    acct.WHATNOT_HOLDS: TO_DECIDE,
    acct.SWEAT_EQUITY: TO_DECIDE,
    "6130": TO_DECIDE,
    "6150": TO_DECIDE,
    "6180": TO_DECIDE,
    "6190": TO_DECIDE,
    "6500": TO_DECIDE,
    acct.CHARITABLE_CONTRIBUTIONS: TO_DECIDE,
}
TO_CHECK = {
    "9": "The mileage rate or the real costs, not both: see mileage-log.csv",
    "24b": "The whole amount: often only half counts",
    TO_DECIDE: "These may not count for this form, or not in full",
}


def schedule_c(session: Session, first: date, last: date) -> Table:
    """Every account with an amount in the year, under the line it most likely goes to. It adds up to the net profit."""
    net = reports.net_by_account(session, first, last)
    accounts = session.scalars(select(Account).where(Account.kind.in_(reports.PROFIT_AND_LOSS_KINDS)))
    by_line: dict[str, list[Account]] = {}
    for account in sorted(accounts, key=lambda each: (each.code or "", each.name)):
        if net.get(account.id):
            by_line.setdefault(_line_of(account), []).append(account)
    table = [["Line", "Schedule C", "Code", "Account", "Amount", "Check"]]
    profit = 0
    for line, title in LINES.items():
        in_line = by_line.get(line, [])
        sign = -1 if line in ADDS_TO_PROFIT else 1
        table += [[line, title, each.code or "", each.name, fmt(sign * net[each.id]), ""] for each in in_line]
        if in_line:
            total = sum(net[each.id] for each in in_line)
            profit -= total
            table.append([line, f"Total: {title}", "", "", fmt(sign * total), TO_CHECK.get(line, "")])
    table.append(["", "Net profit in the books", "", "", fmt(profit), "The same as in profit-and-loss.csv"])
    inventory_id = acct.find_account_id(session, acct.CARD_INVENTORY)
    for line, title, day in (
        ("35", "Inventory at the start of the year", first - timedelta(days=1)),
        ("41", "Inventory at the end of the year", last),
    ):
        cost = reports.net_by_account(session, None, day).get(inventory_id, 0)
        table.append([line, title, "", "", fmt(cost), "Cost of goods sold, Part III"])
    return table


def _line_of(account: Account) -> str:
    if account.books_as in LINE_BY_CODE:
        return LINE_BY_CODE[account.books_as]
    if account.xero_type == OTHER_INCOME_TYPE:
        return TO_DECIDE
    if account.xero_type == "Depreciation":
        return "13"
    return {AccountKind.INCOME: "1", AccountKind.COST: "4", AccountKind.EXPENSE: "27b"}[account.kind]


def owner_pay(session: Session, first: date, last: date) -> Table:
    """What each owner took out and put in during the year. CARDLOT can't know which of it was pay."""
    table = [["Owner", "Share", "Taken out", "Put in"]]
    totals = [0, 0]
    for owner in owner_accounts.all_owners(session):
        out = _booked(session, owner.draws_code, first, last)
        put_in = -_booked(session, owner.capital_code, first, last)
        share = owners.words_between(session, owner, first, last)
        if not out and not put_in and share == owners.share_words(0):
            continue
        table.append([owner.name, share, fmt(out), fmt(put_in)])
        totals = [totals[0] + out, totals[1] + put_in]
    table.append(["Total", "", *map(fmt, totals)])
    wages = _booked(session, acct.WAGES, first, last)
    table.append(["Wages and salaries in the books, everyone together", "", fmt(wages), ""])
    table.append(["The books don't say which of the money taken out was pay, a dividend or a loan.", "", "", ""])
    return table


def payroll(session: Session, first: date, last: date) -> Table | None:
    """The pay runs of the business year (#434), next to what the books say. None without any."""
    runs = [run for run in reversed(pay_runs.runs_between(session, first, last)) if not pay_runs.waits(run)]
    if not runs:
        return None

    def amounts(totals: pay_runs.Totals | PayRun) -> list[str]:
        return list(map(fmt, (totals.gross_cents, totals.held_back_cents, totals.net_cents, totals.employer_tax_cents)))

    wages, taxes = (fmt(_booked(session, code, first, last)) for code in (acct.WAGES, acct.PAYROLL_TAXES))
    return [
        ["Paid on", "Gross pay", "Held back (taxes and more)", "Net pay", "Employer's taxes"],
        *([run.entry.entry_date.isoformat(), *amounts(run)] for run in runs),
        ["Total", *amounts(pay_runs.totals_of(runs))],
        ["In the books, everything", wages, "", "", taxes],
        [
            "Typed, or read from the payroll company's file. Its own year-end reports go before this.",
            *[""] * 4,
        ],
    ]


def _booked(session: Session, code: str, first: date, last: date) -> int:
    """Debits less credits in the account during the year, without what only carries an older balance over."""
    booked = (
        select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0))
        .join(JournalEntry)
        .join(Account)
        .where(
            Account.books_as == code,
            JournalEntry.status.in_(reports.BOOKED_STATUSES),
            JournalEntry.entry_date.between(first, last),
            JournalEntry.source != EntrySource.OPENING,
            JournalEntry.reference.not_like(f"{business.PROFIT_SPLIT_REFERENCE}%"),
        )
    )
    return session.scalar(booked)


# Made only for a business that files this way.
FILES_BY_TREATMENT: dict[str, dict[str, Callable[[Session, date, date], Table]]] = {
    business.OWNERS_RETURN: {SCHEDULE_C: schedule_c},
    **dict.fromkeys(business.CORPORATIONS, {OWNER_PAY: owner_pay}),
}
# What the accountant opens first, where that isn't the usual order.
FIRST_FILES = {
    business.OWNERS_RETURN: (SCHEDULE_C,),
    **dict.fromkeys(business.CORPORATIONS, ("trial-balance.csv", "balance-sheet.csv", OWNER_PAY)),
}
