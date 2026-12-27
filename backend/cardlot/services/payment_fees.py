"""What a way to be paid usually keeps, such as 2.6% + $0.10 on a card reader (#493). The forms fill it in and a person
can change it for each sale. Only the fee on the sale is ever booked, so a change here leaves every past sale alone."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import BusinessChoice, User
from ..money import dollars
from ..permissions import Permission, require
from . import accounts as acct
from . import business_choices

KEY = "payment_fees"
MOST_DECIMALS = 3
MOST_FIXED_CENTS = 10_000


@dataclass(frozen=True)
class UsualFee:
    percent: str = "0"  # of everything the buyer pays: "2.6"
    fixed_cents: int = 0  # on top, for each sale


def usual_fees(session: Session) -> dict[str, UsualFee]:
    """By payment method, as a sale saves it. A way to pay that isn't here fills nothing in."""
    row = session.get(BusinessChoice, KEY)
    return {payment: UsualFee(**fee) for payment, fee in row.value.items()} if row else {}


def save(session: Session, user: User | None, fees: dict[str, UsualFee]) -> dict[str, UsualFee]:
    """The whole list. A fee of nothing leaves it."""
    require(user, "change the usual fees", Permission.BUSINESS)
    cleaned = {}
    for payment, fee in fees.items():
        fee = checked(fee, _name(session, payment))
        if fee != UsualFee():
            cleaned[payment] = fee
    said = ", ".join(f"{_name(session, payment)} {words(fee)}" for payment, fee in cleaned.items())
    values = {payment: asdict(fee) for payment, fee in cleaned.items()}
    business_choices.save(session, user, KEY, values, f"usual fees: {said or 'none'}")
    return cleaned


def checked(fee: UsualFee, name: str) -> UsualFee:
    """The fee as it is saved, or why it can't be. ``name`` is what keeps it."""
    percent = _percent(fee.percent, name)
    if not 0 <= fee.fixed_cents <= MOST_FIXED_CENTS:
        raise BookkeepingError(f"The fixed fee of {name} is $0 to {dollars(MOST_FIXED_CENTS)} for each sale.")
    return UsualFee(f"{percent.normalize():f}", fee.fixed_cents)


def words(fee: UsualFee) -> str:
    return f"{fee.percent}% + {dollars(fee.fixed_cents)}"


def _name(session: Session, payment: str) -> str:
    try:
        method = acct.PaymentMethod(payment)
    except ValueError:
        method = None
    if method is None or not acct.keeps_fee(method) or not acct.can_be_paid_into(session, method):
        raise BookkeepingError("Only a way for buyers to pay you, other than cash and Zelle, can have a fee.")
    return acct.payment_name(session, method)


def _percent(typed: str, name: str) -> Decimal:
    try:
        percent = Decimal(typed.strip() or "0")
    except InvalidOperation:
        percent = Decimal(-1)
    if not percent.is_finite() or not 0 <= percent < 100 or -percent.as_tuple().exponent > MOST_DECIMALS:
        raise BookkeepingError(f"Type the percentage of {name} as a number such as 2.6.")
    return percent
