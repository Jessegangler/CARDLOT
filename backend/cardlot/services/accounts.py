"""Account codes the posting rules use, and how a payment method maps to an account.

Codes are Xero's (flowchart B9 B). Bank-type accounts without a Xero code are found by name.
"""

from __future__ import annotations

import enum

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
CLEARING = "9000"


class PaymentMethod(enum.StrEnum):
    """How money left or came in (B1 A, B4 A). Zelle lands straight in the bank."""

    BANK = "bank"
    SHOW_CASH = "show_cash"
    PAYPAL = "paypal"
    VENMO = "venmo"
    ZELLE = "zelle"
    PARTNER_PERSONAL = "partner_personal"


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
    """The id of the account with this Xero code, or this name for the uncoded bank accounts. None when the chart
    does not have it, for screens that work before the books are set up. ``BUSINESS_BANK`` means the account picked
    in Settings, when one is."""
    if code_or_name == BUSINESS_BANK and (chosen := chosen_bank(session)):
        return chosen.id
    return session.scalars(
        select(Account.id).where((Account.code == code_or_name) | (Account.name == code_or_name))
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
    if method != PaymentMethod.PARTNER_PERSONAL:
        return account_id(session, ACCOUNT_BY_PAYMENT_METHOD[method])
    if partner is None or personal_choice is None:
        raise BookkeepingError("An owner paid personally: say which owner, and pay back or add to capital.")
    owner = owner_accounts.owner_by_key(session, partner)
    if personal_choice == PersonalPaymentChoice.PAY_BACK:
        return account_id(session, DUE_TO_MEMBER)
    return owner_accounts.capital_account_id(session, owner)
