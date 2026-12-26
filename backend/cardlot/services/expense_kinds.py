"""The kinds of expense a business logs (#586), such as rent, and the account each one goes to.

The owner adds, renames and hides kinds, and picks their accounts, under Settings › My business. An entry keeps the
account it was booked to, so none of that changes a past figure. Code that needs one certain kind finds it by its key,
which never changes.
"""

from __future__ import annotations

import enum
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Account, ExpenseKind, User, utcnow
from ..permissions import Permission, require
from . import accounts as acct
from .chart import NOT_OURS


class ExpenseCategory(enum.StrEnum):
    """The keys of the kinds every business starts with. One the owner added has a key made by ``add``."""

    SHIPPING_SUPPLIES = "shipping_supplies"
    POSTAGE_AND_LABELS = "postage_and_labels"
    EQUIPMENT_AND_STORAGE = "equipment_and_storage"
    COMPUTERS = "computers"
    SOFTWARE_AND_SUBSCRIPTIONS = "software_and_subscriptions"
    MEALS = "meals"
    TAX_PREPARER = "tax_preparer"
    STARTUP = "startup"
    MERCHANT_FEES = "merchant_fees"
    PAYPAL_FEES = "paypal_fees"
    BOOTH_AND_TABLE_FEES = "booth_and_table_fees"
    MILEAGE_PARKING_TOLLS = "mileage_parking_tolls"
    BANK_FEES = "bank_fees"
    CHARITY = "charity"
    UNKNOWN = "unknown"
    RENT = "rent"
    INSURANCE = "insurance"
    TRAVEL = "travel"
    ADVERTISING = "advertising"
    PAID_HELP = "paid_help"


# B6 A: key, name and account, in the order the screens list them: the everyday ones first. Unknown goes to 9000
# Clearing for the approver (B0: stop, don't guess).
FIRST_KINDS: list[tuple[ExpenseCategory, str, str]] = [
    (ExpenseCategory.SHIPPING_SUPPLIES, "Shipping supplies (mailers, top loaders, tape)", "6351"),
    (ExpenseCategory.POSTAGE_AND_LABELS, "Postage and labels", acct.SHIPPING_AND_POSTAGE),
    (ExpenseCategory.SOFTWARE_AND_SUBSCRIPTIONS, "Subscriptions (PSA, Xero)", "6110"),
    (ExpenseCategory.BOOTH_AND_TABLE_FEES, "Show table or booth fee", "6160"),
    (ExpenseCategory.MILEAGE_PARKING_TOLLS, "Parking and tolls", acct.VEHICLE_EXPENSE),
    (ExpenseCategory.EQUIPMENT_AND_STORAGE, "Equipment and storage", acct.EQUIPMENT_AND_TOOLS),
    (ExpenseCategory.COMPUTERS, "Computer", "1510"),
    (ExpenseCategory.MEALS, "Meals", "6230"),
    (ExpenseCategory.RENT, "Rent", "6300"),
    (ExpenseCategory.INSURANCE, "Insurance", "6210"),
    (ExpenseCategory.TRAVEL, "Travel (flights, hotels)", "6410"),
    (ExpenseCategory.ADVERTISING, "Advertising", acct.ADVERTISING),
    (ExpenseCategory.PAID_HELP, "Paid help (not on payroll)", "6090"),
    (ExpenseCategory.TAX_PREPARER, "Tax preparer", "6290"),
    (ExpenseCategory.STARTUP, "Startup cost", "6005"),
    (ExpenseCategory.MERCHANT_FEES, "Merchant fees", acct.MERCHANT_FEES),
    (ExpenseCategory.PAYPAL_FEES, "PayPal fees", acct.PAYPAL_FEES),
    (ExpenseCategory.BANK_FEES, "Bank fees", "6030"),
    (ExpenseCategory.CHARITY, "Charity", acct.CHARITABLE_CONTRIBUTIONS),
    (ExpenseCategory.UNKNOWN, "Not sure (the approver sorts it)", acct.CLEARING),
]

# What an expense may be booked to: something used up, or something bought to keep, such as a computer.
ACCOUNT_TYPES = ("Expense", "Direct Costs", "Fixed Asset")
# CARDLOT works these out itself, from the cards sold and the payouts. An expense in them would throw that off.
KEPT_BY_CARDLOT = (
    acct.COST_OF_GOODS_SOLD,
    acct.EBAY_FEES,
    acct.EBAY_HOLDS,
    acct.WHATNOT_HOLDS,
    acct.SWEAT_EQUITY,
    acct.SALES_TAX_PAID,
)


def first_kinds() -> list[ExpenseKind]:
    return [ExpenseKind(key=key.value, name=name, account_code=code) for key, name, code in FIRST_KINDS]


def kinds(session: Session) -> list[ExpenseKind]:
    """Every kind, the hidden ones too. "Not sure" is the last, after those the owner added."""
    listed = session.scalars(select(ExpenseKind).order_by(ExpenseKind.id))
    return sorted(listed, key=lambda kind: kind.key == ExpenseCategory.UNKNOWN)


def account_to_book(session: Session, key: str) -> str:
    """The code of the account that a new expense of this kind goes to."""
    kind = _kind(session, key)
    if kind.hidden_at is not None:
        raise BookkeepingError(f'"{kind.name}" is hidden, so it takes no new expenses. Pick another kind.')
    return kind.account_code


def table_fee_accounts(session: Session) -> list[str]:
    """Where the fees for a show's table are: also where they went before the owner picked another account."""
    kind = _kind(session, ExpenseCategory.BOOTH_AND_TABLE_FEES)
    return [kind.account_code, *kind.earlier_account_codes]


def accounts_in_use(session: Session) -> set[str]:
    """The accounts new expenses go to, and those a show's table fee is looked up in."""
    shown = {kind.account_code for kind in kinds(session) if kind.hidden_at is None}
    return shown | set(table_fee_accounts(session))


def pickable_accounts(session: Session) -> list[Account]:
    """The accounts a kind may go to. One without a code never is."""
    may_go_to = (
        Account.active,
        Account.xero_type.in_(ACCOUNT_TYPES),
        Account.code.is_not(None),
        Account.books_as.not_in((*KEPT_BY_CARDLOT, NOT_OURS)),
    )
    return list(session.scalars(select(Account).where(*may_go_to).order_by(Account.code)))


def add(session: Session, user: User | None, name: str, account_code: str) -> ExpenseKind:
    require(user, "change the kinds of expense", Permission.SET_UP_BOOKS)
    kind = ExpenseKind(
        key=f"own_{uuid.uuid4().hex}",
        name=_free_name(session, name),
        account_code=_checked_account(session, account_code),
    )
    session.add(kind)
    session.flush()
    audit.log(session, user, "expense_kind.add", "expense_kind", kind.id, f"{kind.name}, to {kind.account_code}")
    return kind


def change(
    session: Session,
    user: User | None,
    key: str,
    name: str | None = None,
    account_code: str | None = None,
    hidden: bool | None = None,
) -> ExpenseKind:
    """What is None stays as it is."""
    require(user, "change the kinds of expense", Permission.SET_UP_BOOKS)
    kind = _kind(session, key)
    moves = account_code is not None and account_code != kind.account_code
    if kind.key == ExpenseCategory.UNKNOWN and (moves or hidden):
        raise BookkeepingError(
            f'"{kind.name}" always goes to {acct.CLEARING}, where the approver sorts it, so it can only be renamed.'
        )
    if name is not None:
        kind.name = _free_name(session, name, kind)
    if moves:
        kind.earlier_account_codes = [*kind.earlier_account_codes, kind.account_code]
        kind.account_code = _checked_account(session, account_code)
    if hidden:
        kind.hidden_at = kind.hidden_at or utcnow()
    elif hidden is False and kind.hidden_at is not None:
        _checked_account(session, kind.account_code)  # it may have been archived while the kind was hidden
        kind.hidden_at = None
    said = f"{kind.name}, to {kind.account_code}{', hidden' if kind.hidden_at else ''}"
    audit.log(session, user, "expense_kind.change", "expense_kind", kind.id, said)
    session.flush()
    return kind


def _kind(session: Session, key: str) -> ExpenseKind:
    kind = session.scalars(select(ExpenseKind).where(ExpenseKind.key == key)).first()
    if kind is None:
        raise NotFound(f'There is no kind of expense "{key}".')
    return kind


def _free_name(session: Session, name: str, mine: ExpenseKind | None = None) -> str:
    """``name`` tidied, if no other kind has it."""
    tidy = " ".join(name.split())
    if not tidy:
        raise BookkeepingError("Give the kind of expense a name.")
    for each in kinds(session):
        if each is not mine and each.name.casefold() == tidy.casefold():
            hint = " It is hidden: show it again." if each.hidden_at else ""
            raise BookkeepingError(f'There is already a kind called "{each.name}".{hint}')
    return tidy


def _checked_account(session: Session, code: str) -> str:
    if code not in {account.books_as for account in pickable_accounts(session)}:
        raise BookkeepingError(
            f"An expense can't go to account {code}. Pick a cost, expense or fixed asset account that is in use."
        )
    return code
