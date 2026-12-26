"""Which account of the business's own chart CARDLOT books each thing to (#432).

The posting rules know their accounts by our own codes, such as 1290 for the cards in stock. A chart from another
program has other codes, or has ours on something else. Here a person says which of their accounts is meant, or has the
missing one made. An account that already goes by our code needs nothing.

Each thing has an account of its own: a refund, for one, finds the price and the shipping of a sale by where they are.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..imports.any_sheet.fields import plain_heading
from ..models import HISTORY_SOURCES, Account, AccountKind, EntrySource, JournalEntry, JournalLine, User
from ..permissions import Permission, require
from . import accounts as acct
from .chart import KIND_BY_XERO_TYPE, NOT_OURS, ChartRow, add_for_posting, recommended_chart
from .chart_admin import account_label, ordered_accounts, posting_rule_accounts

# What other programs call them, as ``plain_heading`` writes it. Only to suggest: a person says yes.
ALSO_CALLED = {
    acct.ACCOUNTS_RECEIVABLE: {"accounts receivable a r"},
    acct.CASH_ON_HAND: {"petty cash", "cash", "cash drawer"},
    acct.CARD_INVENTORY: {"inventory", "inventory asset"},
    acct.SALES_TAX: {"sales tax payable"},
    acct.SALE_OF_GOODS: {"sales", "sales of product income"},
    acct.EBAY_SHIPPING_INCOME: {"shipping income"},
    acct.SHIPPING_AND_POSTAGE: {"shipping", "postage", "shipping and delivery expense"},
    acct.ADVERTISING: {"advertising and marketing", "advertising and promotion"},
    acct.MERCHANT_FEES: {"merchant account fees"},
    acct.ACCOUNTS_PAYABLE: {"accounts payable a p"},
    acct.PAYROLL_TAXES: {"payroll taxes", "payroll tax expenses"},
    acct.WAGES: {"wages", "payroll", "payroll expenses", "payroll wage expenses"},
}
# Entries that people typed, or that came from before CARDLOT. The posting rules made none of them.
NOT_BY_THE_RULES = (EntrySource.OPENING, *HISTORY_SOURCES, EntrySource.MANUAL, EntrySource.BANK)


@dataclass(frozen=True)
class Use:
    """One thing CARDLOT books, and where."""

    code: str  # ours
    name: str
    kind: AccountKind
    account: Account | None  # None: missing, so whatever books there is refused
    suggested: Account | None
    is_fixed: bool  # entries of CARDLOT are on it, so it can't become another account


def uses(session: Session) -> list[Use]:
    accounts = ordered_accounts(session)
    needed = posting_rule_accounts(session)
    by_code = {account.books_as: account for account in accounts}
    taken = {account.id for account in accounts if account.books_as in needed}
    free = [account for account in accounts if account.active and account.id not in taken]
    booked_by_rules = set(
        session.scalars(
            select(JournalLine.account_id).join(JournalEntry).where(JournalEntry.source.not_in(NOT_BY_THE_RULES))
        )
    )
    found = []
    for row in recommended_chart():
        if row.code is None or row.code not in needed:
            continue  # PayPal, Venmo and the bank go by their name, or are picked in Settings
        kind = KIND_BY_XERO_TYPE[row.xero_type]
        account = by_code.get(row.code)
        is_fixed = account is not None and account.id in booked_by_rules
        if account is not None and account.kind != kind and not is_fixed:
            account = None  # their own account that happens to have our code
        suggested = None if account else next((each for each in free if _is_called(each, row, kind)), None)
        found.append(Use(row.code, row.name, kind, account, suggested, is_fixed))
    return found


def _is_called(account: Account, row: ChartRow, kind: AccountKind) -> bool:
    names = {plain_heading(row.name)} | ALSO_CALLED.get(row.code, set())
    return account.kind == kind and plain_heading(account.name) in names


def match(session: Session, user: User | None, chosen: Mapping[str, int | None]) -> list[Use]:
    """``chosen``: our code -> their account, or None to make a new one. All of it, or nothing."""
    require(user, "change the chart of accounts", Permission.SET_UP_BOOKS)
    use_of = {use.code: use for use in uses(session)}
    changes = {}
    for code, account_id in chosen.items():
        use = use_of.get(code)
        if use is None:
            raise BookkeepingError(f"CARDLOT books nothing to {code}.")
        if use.account is not None and use.account.id == account_id:
            continue
        if use.is_fixed:
            raise BookkeepingError(
                f"CARDLOT has booked to {account_label(use.account)} already, so {use.name} stays there."
            )
        changes[code] = account_id
    # First let go of what they were, so two accounts can change places.
    for account in session.scalars(select(Account).where(Account.books_as.in_(changes))):
        account.used_for = NOT_OURS if account.code in changes else ""
    session.flush()
    for code, account_id in changes.items():
        account = add_for_posting(session, code) if account_id is None else _use(session, use_of[code], account_id)
        audit.log(session, user, "account.match", "account", account.id, f"{account_label(account)} for {code}")
    return uses(session)


def _use(session: Session, use: Use, account_id: int) -> Account:
    account = session.get(Account, account_id)
    if account is None or not account.active:
        raise BookkeepingError(f"Pick an account that is in use for {use.name}.")
    if account.kind != use.kind:
        raise BookkeepingError(
            f"{account_label(account)} is {account.kind.value}. For {use.name}, pick one that is {use.kind.value}."
        )
    chosen = acct.chosen_bank(session)
    if account.books_as in posting_rule_accounts(session) or (chosen is not None and account.id == chosen.id):
        raise BookkeepingError(
            f"{account_label(account)} is used for something else already. Pick another, or a new one."
        )
    account.used_for = use.code if account.code != use.code else ""
    session.flush()
    return account
