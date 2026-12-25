"""Account codes the posting rules use, and how a payment method or a partner maps to an account.

Codes are Xero's (flowchart B9 B). Bank-type accounts without a Xero code are found by name.
"""

from __future__ import annotations

import enum

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Account, BusinessProfile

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


class Partner(enum.StrEnum):
    JESSE = "jesse"
    LUCAS = "lucas"
    JAREN = "jaren"


CAPITAL_ACCOUNT_BY_PARTNER = {Partner.JESSE: "3100", Partner.LUCAS: "3110", Partner.JAREN: "3120"}
DRAWS_ACCOUNT_BY_PARTNER = {Partner.JESSE: "3200", Partner.LUCAS: "3210", Partner.JAREN: "3220"}


class PersonalPaymentChoice(enum.StrEnum):
    """B1 A / B6 C: when a partner paid personally, Jesse picks each time."""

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
    partner: Partner | None = None,
    personal_choice: PersonalPaymentChoice | None = None,
) -> int:
    """The account money comes out of (or goes into) for a payment method."""
    if method != PaymentMethod.PARTNER_PERSONAL:
        return account_id(session, ACCOUNT_BY_PAYMENT_METHOD[method])
    if partner is None or personal_choice is None:
        raise BookkeepingError("A partner paid personally: say which partner, and pay back or add to capital.")
    if personal_choice == PersonalPaymentChoice.PAY_BACK:
        return account_id(session, DUE_TO_MEMBER)
    return account_id(session, CAPITAL_ACCOUNT_BY_PARTNER[partner])
