"""Starting the books on a day, with what the business had then (#589): from another program's trial balance, or from a
few typed amounts when there were no books.

All of it is one journal entry, dated the day before the start. A start in the middle of the business year brings the
year's income and costs so far along, so that year's profit is complete. Nothing from before the start can be booked
after that (``ledger.require_after_start``): it is in these balances already.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import start_transaction
from ..errors import BookkeepingError
from ..imports.balance_list import BalanceRow
from ..models import HISTORY_SOURCES, Account, AccountKind, EntrySource, JournalEntry, JournalLine, User
from ..money import Cents, dollars
from ..permissions import Permission, require
from . import accounts as acct
from . import business, entry_undo, ledger, low_value_cards, reports
from .booking import book
from .chart import KIND_BY_XERO_TYPE, XERO_BANK_TYPE
from .chart_admin import AccountInput, account_label, create_account
from .go_live import InventoryComparison, compare_inventory

REFERENCE = "Starting balances"
OWNERS_ACCOUNT = "Owners' Starting Money"
EQUITY_TYPE = "Equity"

# What other programs and people call an account, and ours for it. Only a suggestion: the person sees it first.
OUR_ACCOUNT_BY_NAME = {
    "inventory": acct.CARD_INVENTORY,
    "inventory asset": acct.CARD_INVENTORY,
    "merchandise inventory": acct.CARD_INVENTORY,
    "cards": acct.CARD_INVENTORY,
    "cards in stock": acct.CARD_INVENTORY,
    "cash": acct.CASH_ON_HAND,
    "cash box": acct.CASH_ON_HAND,
    "cash on hand": acct.CASH_ON_HAND,
    "petty cash": acct.CASH_ON_HAND,
    "accounts receivable": acct.ACCOUNTS_RECEIVABLE,
    "accounts receivable (a/r)": acct.ACCOUNTS_RECEIVABLE,
    "accounts payable": acct.ACCOUNTS_PAYABLE,
    "accounts payable (a/p)": acct.ACCOUNTS_PAYABLE,
    "sales tax payable": acct.SALES_TAX,
    "sales tax": acct.SALES_TAX,
    "retained earnings": reports.RETAINED_EARNINGS,
    "sales": acct.SALE_OF_GOODS,
    "sales income": acct.SALE_OF_GOODS,
    "sales of product income": acct.SALE_OF_GOODS,
    "cost of goods sold": acct.COST_OF_GOODS_SOLD,
    "cost of sales": acct.COST_OF_GOODS_SOLD,
    "ebay fees": acct.EBAY_FEES,
    "shipping": acct.SHIPPING_AND_POSTAGE,
    "postage": acct.SHIPPING_AND_POSTAGE,
}

# The kinds QuickBooks and Wave use, the headings in Xero's report, and Xero's type for each.
XERO_TYPE_BY_THEIR_TYPE = {
    **{name.casefold(): name for name in KIND_BY_XERO_TYPE},
    "accounts receivable (a/r)": "Accounts Receivable",
    "accounts payable (a/p)": "Accounts Payable",
    "asset": "Current Asset",
    "assets": "Current Asset",
    "current assets": "Current Asset",
    "other current asset": "Current Asset",
    "other current assets": "Current Asset",
    "fixed assets": "Fixed Asset",
    "other asset": "Non-Current Asset",
    "other assets": "Non-Current Asset",
    "credit card": "Current Liability",
    "liability": "Current Liability",
    "liabilities": "Current Liability",
    "current liabilities": "Current Liability",
    "other current liability": "Current Liability",
    "other current liabilities": "Current Liability",
    "long term liability": "Non-current Liability",
    "long term liabilities": "Non-current Liability",
    "income": "Revenue",
    "cost of goods sold": "Direct Costs",
    "less cost of sales": "Direct Costs",
    "expenses": "Expense",
    "other expense": "Expense",
    "other expenses": "Expense",
    "operating expenses": "Expense",
    "less operating expenses": "Expense",
}

# Where the numbering starts for a new account that brings no free number of its own. Inside our own ranges.
FIRST_NEW_CODE = {
    AccountKind.ASSET: 1900,
    AccountKind.LIABILITY: 2900,
    AccountKind.CAPITAL: 3900,
    AccountKind.INCOME: 4900,
    AccountKind.COST: 5910,
    AccountKind.EXPENSE: 6900,
}


@dataclass(frozen=True)
class Suggestion:
    """Where a row of the file goes: an account of the chart, or a new one of this type. Neither: the person says."""

    row: BalanceRow
    account_id: int | None
    new_type: str


@dataclass(frozen=True)
class StartLine:
    """One account's balance. Without ``account_id`` it makes ``new_name``, of Xero type ``new_type``."""

    debit_cents: Cents = 0
    credit_cents: Cents = 0
    account_id: int | None = None
    new_name: str = ""
    new_type: str = ""
    new_code: str = ""


@dataclass(frozen=True)
class Status:
    """``entry`` is None until the books are started. ``why_not``: why they can't be, or why it can't be undone."""

    entry: JournalEntry | None
    why_not: str
    cards_cost_cents: Cents  # the cards in stock that no entry has brought into the books yet
    inventory: InventoryComparison | None
    # Our accounts for the questions a business without books answers. None: the chart doesn't have it yet.
    cards_account_id: int | None
    on_the_way_account_id: int | None
    sales_tax_account_id: int | None


def status(session: Session) -> Status:
    entry = ledger.starting_entry(session)
    return Status(
        entry=entry,
        why_not=_why_no_undo(session, entry) if entry else _why_no_start(session),
        cards_cost_cents=_cards_not_in_books(session),
        inventory=compare_inventory(session) if entry else None,
        cards_account_id=acct.find_account_id(session, acct.CARD_INVENTORY),
        on_the_way_account_id=acct.find_account_id(session, acct.ACCOUNTS_RECEIVABLE),
        sales_tax_account_id=acct.find_account_id(session, acct.SALES_TAX),
    )


def suggest(session: Session, rows: Sequence[BalanceRow]) -> list[Suggestion]:
    accounts = list(session.scalars(select(Account).where(Account.active)))
    by_name = {account.name.casefold(): account for account in accounts}
    by_code = {account.code: account for account in accounts if account.code}
    suggestions, used = [], set()
    for row in rows:
        name = row.name.casefold()
        their_type = row.type_name.casefold()
        new_type = XERO_TYPE_BY_THEIR_TYPE.get(their_type, "")
        account = by_name.get(name) or by_code.get(OUR_ACCOUNT_BY_NAME.get(name, ""))
        # The same name for another kind of account is a coincidence. And two rows never land in one unasked.
        if account and (account.id in used or (new_type and KIND_BY_XERO_TYPE[new_type] != account.kind)):
            account = None
        if account:
            used.add(account.id)
        suggestions.append(Suggestion(row, account.id if account else None, "" if account else new_type))
    return suggestions


def start(
    session: Session, user: User | None, balance_date: date, lines: Sequence[StartLine], rest_to_owners: bool
) -> JournalEntry:
    """Book what the business had at the end of ``balance_date``. ``rest_to_owners``: what is left between what it had
    and what it owed is the owners' own money. Without it the lines have to balance by themselves."""
    require(user, "start the books", Permission.SET_UP_BOOKS)
    start_transaction(session)  # from here nobody else can start the books too
    if why := _why_no_start(session):
        raise BookkeepingError(why)
    if balance_date >= business.today(session):
        raise BookkeepingError("The books start today at the latest. Nothing was saved.")
    _refuse_entries_before(session, balance_date)
    entry_lines = [
        ledger.LineInput(account_id_for(session, user, line), line.debit_cents, line.credit_cents, REFERENCE)
        for line in lines
        if line.debit_cents or line.credit_cents
    ]
    difference = sum(line.debit_cents - line.credit_cents for line in entry_lines)
    if difference and rest_to_owners:
        owners_id = _owners_account_id(session, user)
        amounts = {"credit_cents": difference} if difference > 0 else {"debit_cents": -difference}
        entry_lines.append(ledger.LineInput(owners_id, **amounts, description=REFERENCE))
    elif difference:
        side = "debits are" if difference > 0 else "credits are"
        raise BookkeepingError(f"The {side} {dollars(abs(difference))} more than the other side. Nothing was saved.")
    if not entry_lines:
        raise BookkeepingError("Every amount is empty, so there is nothing to start with.")
    return book(
        session,
        user,
        entry_date=balance_date,
        reference=REFERENCE,
        source=EntrySource.OPENING,
        lines=entry_lines,
        post_now=True,
    )


def undo(session: Session, user: User | None) -> JournalEntry:
    """Take the starting balances out again. The accounts made for them stay in the chart."""
    require(user, "undo the starting balances", Permission.SET_UP_BOOKS)
    start_transaction(session)
    entry = ledger.starting_entry(session)
    if entry is None:
        raise BookkeepingError("There are no starting balances to undo.")
    return entry_undo.reverse_entry(session, user, entry, entry.entry_date)


def have_begun(session: Session) -> bool:
    """Started here, or with the whole history of another program."""
    return bool(_why_no_start(session))


def _why_no_start(session: Session) -> str:
    if ledger.starting_entry(session) is not None:
        return "The books already have their starting balances. Undo those first."
    if session.scalar(select(JournalEntry.id).where(JournalEntry.source.in_(HISTORY_SOURCES)).limit(1)):
        return "The books already have their whole history from another program, so they need no starting balances."
    return ""


def _why_no_undo(session: Session, entry: JournalEntry) -> str:
    try:
        ledger.require_open_period(session, entry.entry_date)
    except BookkeepingError:
        return f"{entry.entry_date:%B %Y} is locked. Unlock it first."
    return ""


def _refuse_entries_before(session: Session, balance_date: date) -> None:
    """They would count twice: once by themselves, and once inside the balances."""
    earlier = session.scalars(
        select(JournalEntry)
        .where(
            JournalEntry.entry_date <= balance_date,
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.reverses_entry_id.is_(None),
        )
        .order_by(JournalEntry.entry_date)
        .limit(1)
    ).first()
    if earlier is not None:
        raise BookkeepingError(
            f"CARDLOT already has '{earlier.reference}' of {earlier.entry_date:%B} {earlier.entry_date.day}, "
            f"{earlier.entry_date.year}, before the day you start. It would count twice. Start earlier, or undo it "
            "first. Nothing was saved."
        )


def _cards_not_in_books(session: Session) -> Cents:
    """Drafts count as in the books: their cards are in stock already, and posting them brings in the cost."""
    inventory_id = acct.find_account_id(session, acct.CARD_INVENTORY)
    in_books = session.scalar(
        select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0)).where(
            JournalLine.account_id == inventory_id
        )
    )
    return max(low_value_cards.unsold_cost_cents(session) - int(in_books), 0)


def _owners_account_id(session: Session, user: User) -> int:
    found = acct.find_account_id(session, OWNERS_ACCOUNT)
    return found or account_id_for(session, user, StartLine(new_name=OWNERS_ACCOUNT, new_type=EQUITY_TYPE))


def account_id_for(session: Session, user: User, line: StartLine) -> int:
    """The account the person picked, or the new one it makes."""
    if line.account_id is not None:
        return line.account_id
    if line.new_type not in KIND_BY_XERO_TYPE:
        raise BookkeepingError(f"Say which account '{line.new_name}' goes to. Nothing was saved.")
    code = line.new_code.strip() or None
    if code and session.scalar(select(Account.id).where(Account.code == code)):
        code = None
    if code is None and line.new_type != XERO_BANK_TYPE:
        code = _free_code(session, KIND_BY_XERO_TYPE[line.new_type])
    made = create_account(session, user, AccountInput(name=line.new_name, xero_type=line.new_type, code=code))
    return made.id


def _free_code(session: Session, kind: AccountKind) -> str:
    taken = set(session.scalars(select(Account.code).where(Account.code.is_not(None))))
    code = FIRST_NEW_CODE[kind]
    while str(code) in taken:
        code += 1
    return str(code)


def label(entry_line: JournalLine) -> str:
    return account_label(entry_line.account)
