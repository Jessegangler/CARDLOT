"""Closing a business's account (#587): what the business itself does when the front desk of its server asks.

Its connections end at once. For ``DAYS_TO_CHANGE_YOUR_MIND`` days everything stays and can be read, and the front desk
lets nobody change anything. After that the front desk deletes it, and only because the day is written here too.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, PermissionDenied
from ..models import AccountClosing, Role, User
from ..plaid import PlaidClient
from . import bank_connections, desk_people, ebay_account, ebay_health

DAYS_TO_CHANGE_YOUR_MIND = 30


def close(session: Session, desk_key: str, plaid: PlaidClient | None) -> date:
    """Answers the day on which everything is deleted. A bank that can't be cut off now stops it."""
    owner = _owner(session, desk_key)
    try:
        bank_connections.end_all(session, plaid)
    except BookkeepingError as problem:
        raise BookkeepingError(f"The bank can't be disconnected now, so the account stays open: {problem}") from problem
    ebay_account.forget_sign_in(session)
    ebay_health.forget(session)
    delete_on = datetime.now(UTC).date() + timedelta(days=DAYS_TO_CHANGE_YOUR_MIND)
    # A restored backup can bring back the day of an earlier closing, which they had changed their mind about.
    session.execute(delete(AccountClosing))
    session.add(AccountClosing(delete_on=delete_on))
    audit.log(session, owner, "business.close", "business", detail=f"deleted on {delete_on.isoformat()}")
    return delete_on


def keep(session: Session, desk_key: str) -> None:
    """They changed their mind. The connections have to be made again."""
    owner = _owner(session, desk_key)
    if session.execute(delete(AccountClosing)).rowcount:
        audit.log(session, owner, "business.keep", "business")


def owners_emails(session: Session) -> list[str]:
    """Every owner who can get in hears of it, not only the one who did it."""
    mine = select(User.email).where(User.role == Role.APPROVER, User.switched_off_at.is_(None), User.email.is_not(None))
    return list(session.scalars(mine.order_by(User.id)))


def _owner(session: Session, desk_key: str) -> User:
    user = desk_people.signed_in(session, desk_key)
    if user.role != Role.APPROVER:
        raise PermissionDenied("Only an owner can close the account, or keep it.")
    return user
