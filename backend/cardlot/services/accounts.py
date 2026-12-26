"""Account codes the posting rules use, and how a payment method maps to an account.

Codes are Xero's (flowchart B9 B). Bank-type accounts without a Xero code are found by name.
"""

from __future__ import annotations

import enum
import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Account, BusinessProfile
from . import owner_accounts

BUSINESS_BANK = "JLJCARDLOT LLC"
PAYPAL = "PayPal"
VENMO = "Venmo"
ACCOUNTS_RECEIVABLE = "1200"
CASH_ON_HAND = "1280"
CARD_INVENTORY = "1290"
ACCOUNTS_PAYABLE = "2000"
DUE_TO_MEMBER = "2220"
SALES_TAX = "2230"
OWED_TO_CONSIGNORS = "2240"
SALE_OF_GOODS = "4000"
CONSIGNMENT_FEES_EARNED = "4010"
EBAY_SHIPPING_INCOME = "4110"
OTHER_REVENUES = "4200"
COST_OF_GOODS_SOLD = "5000"
SHIPPING_AND_POSTAGE = "5300"
ADVERTISING = "6000"
MERCHANT_FEES = "6040"
EBAY_FEES = "6041"
WHATNOT_FEES = "6042"
EBAY_HOLDS = "6045"
WHATNOT_HOLDS = "6046"
COMMISSIONS_PAID = "6070"
SWEAT_EQUITY = "6101"
EQUIPMENT_AND_TOOLS = "6140"
VEHICLE_EXPENSE = "6440"
SALES_TAX_PAID = "6391"
INTEREST_INCOME = "7000"
CHARITABLE_CONTRIBUTIONS = "8000"
PAYPAL_FEES = "8201"
PAYROLL_TAXES = "6360"
WAGES = "6450"
CLEARING = "9000"


# "account:12" is the money account with id 12. At most nine digits, so nothing longer reaches the database.
MONEY_ACCOUNT_PAYMENT = re.compile(r"account:([1-9]\d{0,8})", re.ASCII)


class PaymentMethod(enum.StrEnum):
    """How money left or came in (B1 A, B4 A). Zelle lands straight in the bank.

    The ones below have always been there. Any other money account, such as a credit card, is ``account:`` and its id
    (#432), so it is saved and sent in the same field.
    """

    BANK = "bank"
    SHOW_CASH = "show_cash"
    PAYPAL = "paypal"
    VENMO = "venmo"
    ZELLE = "zelle"
    PARTNER_PERSONAL = "partner_personal"

    @classmethod
    def _missing_(cls, value: object) -> PaymentMethod | None:
        """What ``PaymentMethod(value)`` gives for a value that isn't listed above; None refuses it."""
        if not isinstance(value, str) or not MONEY_ACCOUNT_PAYMENT.fullmatch(value):
            return None
        method = str.__new__(cls, value)
        method._name_, method._value_ = "MONEY_ACCOUNT", value
        return method

    @property
    def money_account_id(self) -> int | None:
        found = MONEY_ACCOUNT_PAYMENT.fullmatch(self.value)
        return int(found.group(1)) if found else None


ACCOUNT_BY_PAYMENT_METHOD: dict[PaymentMethod, str] = {
    PaymentMethod.BANK: BUSINESS_BANK,
    PaymentMethod.SHOW_CASH: CASH_ON_HAND,
    PaymentMethod.PAYPAL: PAYPAL,
    PaymentMethod.VENMO: VENMO,
    PaymentMethod.ZELLE: BUSINESS_BANK,
}

# B5 C: the fee account per way of being paid. Zelle, bank and cash charge no fee.
FEE_ACCOUNT_BY_PAYMENT_METHOD = {
    PaymentMethod.PAYPAL: PAYPAL_FEES,
    PaymentMethod.VENMO: MERCHANT_FEES,
}


def keeps_fee(method: PaymentMethod) -> bool:
    """Whether a sale paid this way can have a fee (#493). A money account of its own may be a card reader or an app."""
    return method in FEE_ACCOUNT_BY_PAYMENT_METHOD or method.money_account_id is not None


def fee_account(method: PaymentMethod) -> str:
    """Where the fee of a way to pay that ``keeps_fee`` is booked."""
    return FEE_ACCOUNT_BY_PAYMENT_METHOD.get(method, MERCHANT_FEES)


class PersonalPaymentChoice(enum.StrEnum):
    """B1 A / B6 C: when an owner paid personally, the approver picks each time."""

    PAY_BACK = "pay_back"
    ADD_TO_CAPITAL = "add_to_capital"


def chosen_bank(session: Session) -> Account | None:
    """The bank account picked in Settings › My business, or None while none is picked."""
    profile = session.scalars(select(BusinessProfile).limit(1)).first()
    if not profile or not profile.bank_account_id:
        return None
    chosen = session.get(Account, profile.bank_account_id)
    # Never fall back to another account: the money would be booked where nobody said.
    if chosen is None or not chosen.is_bank:
        raise BookkeepingError("The bank account picked in Settings › My business is missing. Tell the approver.")
    return chosen


def business_bank_name(session: Session) -> str:
    chosen = chosen_bank(session)
    return chosen.name if chosen else BUSINESS_BANK


def find_account_id(session: Session, code_or_name: str) -> int | None:
    """The id of the account used for this Xero code (``Account.books_as``), or with this name for the uncoded bank
    accounts. None when the chart does not have it, for screens that work before the books are set up.
    ``BUSINESS_BANK`` means the account picked in Settings, when one is."""
    if code_or_name == BUSINESS_BANK and (chosen := chosen_bank(session)):
        return chosen.id
    return session.scalars(
        select(Account.id).where(
            (Account.books_as == code_or_name) | ((Account.used_for == "") & (Account.name == code_or_name))
        )
    ).first()


def account_id(session: Session, code_or_name: str) -> int:
    """As ``find_account_id``, for what cannot go on without the account."""
    found = find_account_id(session, code_or_name)
    if found is None:
        raise BookkeepingError(f"Account {code_or_name} is missing from the chart of accounts.")
    return found


def payment_account_id(
    session: Session,
    method: PaymentMethod,
    partner: str | None = None,
    personal_choice: PersonalPaymentChoice | None = None,
) -> int:
    """The account money comes out of (or goes into) for a payment method. ``partner`` is an owner's key."""
    if method.money_account_id is not None:
        return _money_account(session, method).id
    if method != PaymentMethod.PARTNER_PERSONAL:
        return account_id(session, ACCOUNT_BY_PAYMENT_METHOD[method])
    if partner is None or personal_choice is None:
        raise BookkeepingError("An owner paid personally: say which owner, and pay back or add to capital.")
    owner = owner_accounts.owner_by_key(session, partner)
    if personal_choice == PersonalPaymentChoice.PAY_BACK:
        return account_id(session, DUE_TO_MEMBER)
    return owner_accounts.capital_account_id(session, owner)


def _money_account(session: Session, method: PaymentMethod) -> Account:
    account = session.get(Account, method.money_account_id)
    if account is None or not account.is_money_account:
        raise BookkeepingError("The account picked for the payment is gone. Pick another one.")
    return account


def can_be_paid_into(session: Session, method: PaymentMethod) -> bool:
    """Whether a buyer's money can land there. A credit card only pays, and a partner's own money isn't ours."""
    if method.money_account_id is not None:
        return _money_account(session, method).is_bank
    return method != PaymentMethod.PARTNER_PERSONAL


def payment_name(session: Session, method: PaymentMethod) -> str:
    """In words: "Venmo", or the account's name."""
    if method.money_account_id is not None:
        account = session.get(Account, method.money_account_id)
        return account.name if account else "an account that is gone"
    return method.value.replace("_", " ").capitalize()


@dataclass(frozen=True)
class PaymentAccount:
    """A money account to pay with or be paid into, beside the ways to pay that every business has."""

    payment: str
    name: str
    is_credit_card: bool
    active: bool


def payment_accounts(session: Session) -> list[PaymentAccount]:
    """Every money account that no fixed payment method stands for. Archived ones too: old sales name them."""
    fixed = {find_account_id(session, name) for name in ACCOUNT_BY_PAYMENT_METHOD.values()}
    return [
        PaymentAccount(f"account:{account.id}", account.name, account.is_credit_card, account.active)
        for account in session.scalars(select(Account).order_by(Account.name))
        if account.is_money_account and account.id not in fixed
    ]
