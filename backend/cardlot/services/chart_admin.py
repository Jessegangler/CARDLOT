"""Chart of accounts upkeep, the way Xero's Chart of accounts screen offers it (flowchart B9 B).

Add an account or a bank account, edit one, archive and restore, delete, change the tax rate of many at once, and
the year-to-date amount per account. Only the approver changes the chart.

Two guards keep the books whole:
- Accounts the posting rules use (1290 Card Inventory, the owners' capital accounts and so on) can't be archived
  or deleted, and their code and name can't change, because the rules find them by code or name.
- An account with anything booked to it can't be deleted (archive it instead), and its kind can't change, so old
  entries never move between the P&L and the balance sheet.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, object_session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Account, CardShowBuy, CardShowSale, FeedLine, JournalLine, MatchRule, Sale, User, WaitingSale
from ..permissions import Permission, require
from . import accounts as acct
from . import business, expense_kinds, expenses, features, owner_accounts, partners, pay_runs, reports, worker_debts
from .chart import (
    KIND_BY_XERO_TYPE,
    MONEY_ACCOUNT_TYPES,
    TAX_EXEMPT,
    TAX_RATES,
    ChartRow,
    add_for_posting,
    add_recommended_accounts,
    recommended_chart,
)
from .consigned_sales import ADDED_WHEN_NEEDED

ACCOUNT_TYPES = tuple(KIND_BY_XERO_TYPE)
PAYMENT_COLUMNS = (
    Sale.payment_method,
    WaitingSale.payment_method,
    CardShowSale.payment_method,
    CardShowBuy.payment_method,
)
# What the recommended chart's bank account is called in a business that hasn't picked its own.
FIRST_BANK = "Business Checking"
# Only a business with workers needs these, and gets them when it does (#434).
FOR_WORKERS = pay_runs.ACCOUNTS | worker_debts.ACCOUNTS
LONGEST_TAX_RATE = Account.tax_rate.type.length


@dataclass(frozen=True)
class AccountInput:
    """What the Add account and Add bank account forms send. Bank accounts may leave the code empty, as in Xero."""

    name: str
    xero_type: str
    code: str | None = None
    description: str = ""
    tax_rate: str = TAX_EXEMPT
    bank_account_number: str = ""


def posting_rule_accounts(session: Session) -> frozenset[str]:
    """Codes (or names, for uncoded bank accounts) that the posting rules book to automatically."""
    bank = acct.business_bank_name(session)
    names = frozenset(
        {
            acct.BUSINESS_BANK,
            acct.PAYPAL,
            acct.VENMO,
            acct.CASH_ON_HAND,
            acct.CARD_INVENTORY,
            acct.DUE_TO_MEMBER,
            acct.SALES_TAX,
            acct.SALE_OF_GOODS,
            acct.EBAY_SHIPPING_INCOME,
            acct.OTHER_REVENUES,
            acct.COST_OF_GOODS_SOLD,
            acct.SHIPPING_AND_POSTAGE,
            acct.ADVERTISING,
            acct.MERCHANT_FEES,
            acct.EBAY_FEES,
            acct.EBAY_HOLDS,
            acct.WHATNOT_HOLDS,
            acct.SWEAT_EQUITY,
            acct.EQUIPMENT_AND_TOOLS,
            acct.VEHICLE_EXPENSE,
            acct.SALES_TAX_PAID,
            acct.INTEREST_INCOME,
            acct.CHARITABLE_CONTRIBUTIONS,
            acct.PAYPAL_FEES,
            acct.CLEARING,
            acct.ACCOUNTS_RECEIVABLE,
            acct.COMMISSIONS_PAID,
            *ADDED_WHEN_NEEDED,
            *(() if "workers" in features.turned_off(session) else FOR_WORKERS),
            reports.RETAINED_EARNINGS,
            *owner_accounts.codes(session),
            *expense_kinds.accounts_in_use(session),
            *expenses.ACCOUNT_BY_OTHER_INCOME.values(),
            *partners.DEBIT_ACCOUNT_BY_CONTRIBUTION.values(),
        }
    )
    return frozenset(bank if name == acct.BUSINESS_BANK else name for name in names)


def missing_posting_rule_accounts(session: Session) -> list[str]:
    """Accounts the posting rules book to that the chart lacks (say, after importing a chart from Xero, which has
    no Venmo or Whatnot accounts). Events that need one are refused until it is added."""
    missing = _missing(session, posting_rule_accounts(session) - ADDED_WHEN_NEEDED - FOR_WORKERS)
    names = [f"{row.code} {row.name}" if row.code else row.name for row in missing]
    return [FIRST_BANK if name == acct.BUSINESS_BANK else name for name in names]


def _missing(session: Session, needed: frozenset[str]) -> list[ChartRow]:
    # An account of another kind that happens to have our code is not the one we mean.
    present = {(known_as, kind) for known_as, kind in session.execute(select(Account.books_as, Account.kind))}
    return [
        row
        for row in recommended_chart()
        if (row.code or row.name) in needed and (row.code or row.name, KIND_BY_XERO_TYPE[row.xero_type]) not in present
    ]


def _give_it_its_own_bank(session: Session, added: list[Account]) -> None:
    """The recommended chart has our own bank account in it, under our name (#442). Another business keeps the one it
    picked, or starts with one it can name itself."""
    profile = business.profile(session)
    ours = next((account for account in added if account.name == acct.BUSINESS_BANK), None)
    if ours is None or profile.legal_name == acct.BUSINESS_BANK:
        return
    if acct.chosen_bank(session) is not None:
        added.remove(ours)
        session.delete(ours)
    else:
        same_name = select(Account).where(func.lower(Account.name) == FIRST_BANK.lower()).limit(1)
        theirs = session.scalar(same_name)
        if theirs is None:
            ours.name = FIRST_BANK
        elif theirs in business.bank_choices(session):  # from their own chart
            added.remove(ours)
            session.delete(ours)
            ours = theirs
        else:  # it is no bank, or not used any more
            ours.name = f"{FIRST_BANK} 2"
        profile.bank_account_id = ours.id
        session.add(profile)
    session.flush()


def add_recommended(session: Session, user: User, posting_rule_accounts_only: bool) -> list[Account]:
    """Fill the chart from the recommended chart: every missing account, or only those the posting rules need."""
    require(user, "change the chart of accounts", Permission.SET_UP_BOOKS)
    needed = posting_rule_accounts(session)
    added = add_recommended_accounts(session, needed if posting_rule_accounts_only else None)
    if posting_rule_accounts_only:
        # What the business's own chart has the code or the name of, on another account.
        added += [add_for_posting(session, row.code) for row in _missing(session, needed) if row.code]
    _give_it_its_own_bank(session, added)
    for owner in owner_accounts.all_owners(session):
        added += owner_accounts.make_missing(session, owner)
    for account in added:
        audit.log(session, user, "account.create", "account", account.id, f"{account_label(account)} (recommended)")
    return added


def is_used_by_posting_rules(account: Account) -> bool:
    session = object_session(account)
    chosen = acct.chosen_bank(session)
    if chosen is not None and account.id == chosen.id:  # by id: it may have a code
        return True
    return account.books_as in posting_rule_accounts(session)


def ytd_by_account(session: Session, today: date) -> dict[int, int]:
    """Booked amount per account since the business year began, positive in the account's normal direction.

    Income, liability and equity accounts count credits as positive; the rest count debits, as Xero's YTD does.
    """
    kind_by_id = {account_id: kind for account_id, kind in session.execute(select(Account.id, Account.kind))}
    net = reports.net_by_account(session, business.year_start(session, today), today)
    return {
        account_id: -amount if kind_by_id[account_id] in reports.CREDIT_NATURE_KINDS else amount
        for account_id, amount in net.items()
    }


def ordered_accounts(session: Session) -> list[Account]:
    """Every account, bank accounts (no code) first, then by code, as Xero lists them."""
    return list(session.scalars(select(Account).order_by(Account.code.is_(None).desc(), Account.code, Account.name)))


def accounts_with_activity(session: Session) -> set[int]:
    """Ids of accounts that any journal line, bank statement line, bank rule or payment points to."""
    used: set[int] = set()
    for model in (JournalLine, FeedLine, MatchRule):
        used.update(session.scalars(select(model.account_id).distinct()))
    for paid_by in PAYMENT_COLUMNS:  # a sale that waits for its payment has no journal line yet
        methods = session.scalars(select(paid_by).where(paid_by.startswith("account:")).distinct())
        used.update(acct.PaymentMethod(method).money_account_id for method in methods)
    return used


def tax_rates(session: Session) -> list[str]:
    """The rates to pick from: ours, and any other the chart brought along from another program."""
    in_chart = session.scalars(select(Account.tax_rate).where(Account.tax_rate != "").distinct())
    return [*TAX_RATES, *sorted(set(in_chart) - set(TAX_RATES))]


def create_account(session: Session, user: User, data: AccountInput, *, any_tax_rate: bool = False) -> Account:
    """``any_tax_rate``: from another program's chart, whose rate names are kept as they are."""
    require(user, "change the chart of accounts", Permission.SET_UP_BOOKS)
    data = _cleaned(data)
    _check_input(session, data, existing=None, any_tax_rate=any_tax_rate)
    account = Account(
        code=data.code,
        name=data.name,
        kind=KIND_BY_XERO_TYPE[data.xero_type],
        xero_type=data.xero_type,
        description=data.description,
        tax_rate=data.tax_rate,
        bank_account_number=data.bank_account_number,
        active=True,
    )
    session.add(account)
    session.flush()
    audit.log(session, user, "account.create", "account", account.id, account_label(account))
    return account


def update_account(
    session: Session, user: User, account_id: int, data: AccountInput, *, any_tax_rate: bool = False
) -> Account:
    """``any_tax_rate`` as in ``create_account``."""
    require(user, "change the chart of accounts", Permission.SET_UP_BOOKS)
    account = _load(session, account_id)
    data = _cleaned(data)
    _check_input(session, data, existing=account, any_tax_rate=any_tax_rate)
    if (
        not account.used_for
        and is_used_by_posting_rules(account)
        and (data.code, data.name) != (account.code, account.name)
    ):
        raise BookkeepingError(
            f"CARDLOT books to {account_label(account)} by itself, so its code and name can't change."
        )
    chosen = acct.chosen_bank(session)
    if chosen is not None and account.id == chosen.id and data.xero_type != account.xero_type:
        raise BookkeepingError(f"The business banks in {account_label(account)}: it has to stay a bank account.")
    new_kind = KIND_BY_XERO_TYPE[data.xero_type]
    if new_kind != account.kind and account.used_for and is_used_by_posting_rules(account):
        raise BookkeepingError(
            f"CARDLOT books to {account_label(account)} by itself, so it can't move from {account.kind.value} to "
            f"{new_kind.value}."
        )
    if new_kind != account.kind and account.id in accounts_with_activity(session):
        raise BookkeepingError(
            f"{account_label(account)} has entries, so it can't move from {account.kind.value} to {new_kind.value}."
        )
    account.code = data.code
    account.name = data.name
    account.kind = new_kind
    account.xero_type = data.xero_type
    account.description = data.description
    account.tax_rate = data.tax_rate
    account.bank_account_number = data.bank_account_number
    session.flush()
    audit.log(session, user, "account.update", "account", account.id, account_label(account))
    return account


def archive_accounts(session: Session, user: User, account_ids: list[int]) -> list[Account]:
    """Archived accounts stay in old entries and reports but take no new entries (ledger refuses them)."""
    require(user, "archive accounts", Permission.SET_UP_BOOKS)
    chosen = _load_many(session, account_ids)
    _refuse_posting_rule_accounts(chosen, "archived")
    for account in chosen:
        account.active = False
        audit.log(session, user, "account.archive", "account", account.id, account_label(account))
    session.flush()
    return chosen


def restore_accounts(session: Session, user: User, account_ids: list[int]) -> list[Account]:
    require(user, "restore accounts", Permission.SET_UP_BOOKS)
    chosen = _load_many(session, account_ids)
    for account in chosen:
        account.active = True
        audit.log(session, user, "account.restore", "account", account.id, account_label(account))
    session.flush()
    return chosen


def delete_accounts(session: Session, user: User, account_ids: list[int]) -> int:
    """Delete accounts nothing points to. All or nothing: one refusal keeps every account."""
    require(user, "delete accounts", Permission.SET_UP_BOOKS)
    chosen = _load_many(session, account_ids)
    _refuse_posting_rule_accounts(chosen, "deleted")
    in_use = accounts_with_activity(session)
    blocked = [account_label(account) for account in chosen if account.id in in_use]
    if blocked:
        raise BookkeepingError(
            f"These have entries, bank lines or bank rules, so nothing was deleted: {', '.join(blocked)}. Archive them "
            "instead."
        )
    for account in chosen:
        audit.log(session, user, "account.delete", "account", account.id, account_label(account))
        session.delete(account)
    session.flush()
    return len(chosen)


def set_tax_rate(session: Session, user: User, account_ids: list[int], tax_rate: str) -> list[Account]:
    require(user, "change tax rates", Permission.SET_UP_BOOKS)
    _check_tax_rate(session, tax_rate)
    chosen = _load_many(session, account_ids)
    for account in chosen:
        account.tax_rate = tax_rate
        audit.log(session, user, "account.tax_rate", "account", account.id, f"{account_label(account)}: {tax_rate}")
    session.flush()
    return chosen


def _cleaned(data: AccountInput) -> AccountInput:
    return AccountInput(
        name=data.name.strip(),
        xero_type=data.xero_type.strip(),
        code=(data.code or "").strip() or None,
        description=data.description.strip(),
        tax_rate=data.tax_rate.strip() or TAX_EXEMPT,
        bank_account_number=data.bank_account_number.strip(),
    )


def _check_input(session: Session, data: AccountInput, existing: Account | None, any_tax_rate: bool) -> None:
    if not data.name:
        raise BookkeepingError("Give the account a name.")
    if data.xero_type not in KIND_BY_XERO_TYPE:
        raise BookkeepingError(f"CARDLOT doesn't know the account type '{data.xero_type}'.")
    if data.code is None and data.xero_type not in MONEY_ACCOUNT_TYPES:
        raise BookkeepingError("Give the account a code. Only bank accounts and credit cards can go without one.")
    if not any_tax_rate:
        _check_tax_rate(session, data.tax_rate)
    elif len(data.tax_rate) > LONGEST_TAX_RATE:
        raise BookkeepingError(f"The tax rate's name is longer than {LONGEST_TAX_RATE} letters: '{data.tax_rate}'.")
    others = select(func.count()).select_from(Account)
    if existing is not None:
        others = others.where(Account.id != existing.id)
    if session.scalar(others.where(func.lower(Account.name) == data.name.lower())):
        raise BookkeepingError(f"There is already an account named '{data.name}'.")
    if data.code is not None and session.scalar(others.where(Account.code == data.code)):
        raise BookkeepingError(f"Code {data.code} is already used by another account.")


def _check_tax_rate(session: Session, tax_rate: str) -> None:
    known = tax_rates(session)
    if tax_rate not in known:
        raise BookkeepingError(f"CARDLOT doesn't know the tax rate '{tax_rate}'. Pick one of: {', '.join(known)}.")


def _refuse_posting_rule_accounts(chosen: list[Account], what: str) -> None:
    protected = [account_label(account) for account in chosen if is_used_by_posting_rules(account)]
    if protected:
        raise BookkeepingError(
            f"CARDLOT books to these by itself, so they can't be {what}: {', '.join(protected)}. Nothing was changed."
        )


def _load(session: Session, account_id: int) -> Account:
    account = session.get(Account, account_id)
    if account is None:
        raise NotFound(
            "This account isn't in the chart of accounts any more. Nothing was changed. Load this page again."
        )
    return account


def _load_many(session: Session, account_ids: list[int]) -> list[Account]:
    if not account_ids:
        raise BookkeepingError("Tick at least one account.")
    return [_load(session, account_id) for account_id in dict.fromkeys(account_ids)]


def account_label(account: Account) -> str:
    """ "1290 Card Inventory", or just the name for a bank account without a code."""
    return f"{account.code} {account.name}" if account.code else account.name
