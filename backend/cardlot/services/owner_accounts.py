"""The owners (#429), each with a capital account and a draws account of their own.

What the posting rules need to know of an owner. Percentages and changes are in services/owners.py.
"""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Account, Owner
from .chart import KIND_BY_XERO_TYPE, TAX_EXEMPT

EQUITY_TYPE = "Equity"
CAPITAL_NAME = "Capital Account"
DRAWS_NAME = "Owner Draws"
# Where the numbering of each starts: 3100, 3110 and so on, and from 3101 when those are used up.
FIRST_CODE = {CAPITAL_NAME: 3100, DRAWS_NAME: 3200}
CODES_EACH = 100
CODE_STEPS = (10, 1)


def all_owners(session: Session) -> list[Owner]:
    """Also who left, in the order they were added. The odd cent of a split follows this order."""
    return list(session.scalars(select(Owner).order_by(Owner.id)))


def owner_by_key(session: Session, key: str) -> Owner:
    owner = session.scalars(select(Owner).where(Owner.key == key)).first()
    if owner is None:
        raise BookkeepingError(f"There is no owner '{key}'. Add them in Settings › My business.")
    return owner


def codes(session: Session) -> set[str]:
    """Every owner's accounts, for what must know them all."""
    return {code for owner in all_owners(session) for code in (owner.capital_code, owner.draws_code) if code}


def draws_codes(session: Session) -> set[str]:
    return {owner.draws_code for owner in all_owners(session) if owner.draws_code}


def capital_account_id(session: Session, owner: Owner) -> int:
    make_missing(session, owner)
    return _by_code(session, owner.capital_code).id


def draws_account_id(session: Session, owner: Owner) -> int:
    make_missing(session, owner)
    return _by_code(session, owner.draws_code).id


def capital_label(session: Session, owner: Owner) -> str:
    return _label(session, owner, CAPITAL_NAME, owner.capital_code)


def draws_label(session: Session, owner: Owner) -> str:
    return _label(session, owner, DRAWS_NAME, owner.draws_code)


def _label(session: Session, owner: Owner, name: str, code: str) -> str:
    """The account as the chart has it, or as it will be called once it is made."""
    account = _by_code(session, code) if code else None
    return f"{account.code} {account.name}" if account else account_name(name, owner.name)


def make_missing(session: Session, owner: Owner) -> list[Account]:
    """Give the owner the accounts they don't have yet. Codes are only picked now, from what the chart has free: a
    chart can come in after its owners. Returns the accounts added."""
    added = []
    for name, field in ((CAPITAL_NAME, "capital_code"), (DRAWS_NAME, "draws_code")):
        code = getattr(owner, field)
        if code and _by_code(session, code) is not None:
            continue
        account = _own_account(session, account_name(name, owner.name), code or _free_code(session, name))
        setattr(owner, field, account.code)
        added.append(account)
    session.flush()
    return added


def account_name(name: str, owner_name: str) -> str:
    return f"{name} - {owner_name}"


def follow_new_name(session: Session, owner: Owner, was: str) -> None:
    """Rename the accounts with the owner. One that got another name in the chart keeps it."""
    for name, code in ((CAPITAL_NAME, owner.capital_code), (DRAWS_NAME, owner.draws_code)):
        account = _by_code(session, code) if code else None
        if account is not None and account.name == account_name(name, was):
            new_name = account_name(name, owner.name)
            if new_name.lower() != account.name.lower():
                _refuse_taken_name(session, new_name)
            account.name = new_name


def _own_account(session: Session, name: str, code: str) -> Account:
    _refuse_taken_name(session, name)
    account = Account(
        code=code,
        name=name,
        kind=KIND_BY_XERO_TYPE[EQUITY_TYPE],
        xero_type=EQUITY_TYPE,
        active=True,
        tax_rate=TAX_EXEMPT,
    )
    session.add(account)
    session.flush()
    return account


def _refuse_taken_name(session: Session, name: str) -> None:
    if session.scalar(select(Account.id).where(func.lower(Account.name) == name.lower())) is not None:
        raise BookkeepingError(f"The chart already has an account named '{name}'. Rename that one or the owner first.")


def _by_code(session: Session, code: str) -> Account | None:
    return session.scalars(select(Account).where(Account.code == code)).first()


def _free_code(session: Session, name: str) -> str:
    taken = codes(session) | set(session.scalars(select(Account.code).where(Account.code.is_not(None))))
    first = FIRST_CODE[name]
    for step in CODE_STEPS:
        for code in range(first, first + CODES_EACH, step):
            if str(code) not in taken:
                return str(code)
    raise BookkeepingError(f"The chart has no free code from {first} to {first + CODES_EACH - 1} for another owner.")
