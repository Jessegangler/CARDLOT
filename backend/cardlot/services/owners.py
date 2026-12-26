"""Who owns the business and how much, with dates (#429): Settings › My business › Owners.

A change says who the owners are from a day on, with a share each, all of it adding up to the whole. Earlier days keep
the shares they had, and an owner who is left out has left from that day but stays in the history.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from fractions import Fraction

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Account, Owner, OwnerShare, User
from ..permissions import Permission, require
from . import business, owner_accounts

# A share is a whole number out of this. It holds every percentage with two decimals (0.01% is 63), and equal shares
# for up to ten owners, so three can have exactly a third each.
WHOLE = 630_000
HUNDREDTH_OF_A_PERCENT = WHOLE // 10_000
# The day of owners who were there before anything was booked, for a business that doesn't say when it began.
SINCE_THE_START = date(1900, 1, 1)
KEY_LENGTH = Owner.key.type.length


@dataclass(frozen=True)
class NewShare:
    """One owner in a change. ``owner_id`` is None for somebody new, who then needs a name."""

    share: int
    owner_id: int | None = None
    name: str = ""


@dataclass(frozen=True)
class Change:
    from_day: date
    shares: dict[int, int]  # by owner id


@dataclass(frozen=True)
class Part:
    """Days in a row with the same owners and shares. No shares: nobody said who owned the business then."""

    first: date
    last: date
    shares: dict[int, int]


def changes(session: Session) -> list[Change]:
    """Every change, oldest first."""
    by_day: dict[date, dict[int, int]] = {}
    for row in session.scalars(select(OwnerShare).order_by(OwnerShare.from_day, OwnerShare.owner_id)):
        by_day.setdefault(row.from_day, {})[row.owner_id] = row.share
    return [Change(day, shares) for day, shares in by_day.items()]


def shares_on(session: Session, day: date) -> dict[int, int]:
    return next((change.shares for change in reversed(changes(session)) if change.from_day <= day), {})


def parts(session: Session, first: date, last: date) -> list[Part]:
    """The days from ``first`` to ``last``, cut where the shares changed."""
    cuts = [change for change in changes(session) if first < change.from_day <= last]
    starts = [Change(first, shares_on(session, first)), *cuts]
    ends = [change.from_day - timedelta(days=1) for change in cuts] + [last]
    return [Part(start.from_day, end, start.shares) for start, end in zip(starts, ends, strict=True)]


def words_between(session: Session, owner: Owner, first: date, last: date) -> str:
    """What the owner had during those days: "40%", or "40%, then 50%" when it changed."""
    said: list[str] = []
    for part in parts(session, first, last):
        words = share_words(part.shares.get(owner.id, 0))
        if part.shares and words not in said[-1:]:
            said.append(words)
    return ", then ".join(said)


def share_words(share: int) -> str:
    """ "40%", "33.33%", or "1/3" for a share that no percentage says exactly."""
    if share % HUNDREDTH_OF_A_PERCENT:
        return str(Fraction(share, WHOLE))
    return f"{share / HUNDREDTH_OF_A_PERCENT / 100:.2f}".rstrip("0").rstrip(".") + "%"


def save_change(session: Session, user: User | None, from_day: date, new_shares: Sequence[NewShare]) -> None:
    """Who the owners are from ``from_day`` until the next change. The same day again replaces what it said."""
    require(user, "change the owners", Permission.BUSINESS)
    _refuse_closed(session, from_day)
    _check_adds_up(new_shares)
    owners = [_owner_of(session, new) for new in new_shares]
    if len({owner.id for owner in owners}) != len(owners):
        raise BookkeepingError("The same owner is in the list twice.")
    session.execute(delete(OwnerShare).where(OwnerShare.from_day == from_day))
    for owner, new in zip(owners, new_shares, strict=True):
        session.add(OwnerShare(owner_id=owner.id, from_day=from_day, share=new.share))
    session.flush()
    if session.scalar(select(Account.id).limit(1)) is not None:
        for owner in owners:
            owner_accounts.make_missing(session, owner)
    said = ", ".join(f"{owner.name} {share_words(new.share)}" for owner, new in zip(owners, new_shares, strict=True))
    audit.log(session, user, "owners.change", "owners", _day_words(from_day), f"{_day_words(from_day)}: {said}")


def remove_change(session: Session, user: User | None, from_day: date) -> None:
    """Take back a change that was a mistake: the shares from before it go on."""
    require(user, "change the owners", Permission.BUSINESS)
    days = [change.from_day for change in changes(session)]
    if from_day not in days:
        raise NotFound("There is no change of owners on that day.")
    if len(days) == 1:
        raise BookkeepingError("A business needs at least one owner, so the only list of owners can't be removed.")
    _refuse_closed(session, from_day)
    session.execute(delete(OwnerShare).where(OwnerShare.from_day == from_day))
    session.flush()
    audit.log(session, user, "owners.remove_change", "owners", _day_words(from_day), _day_words(from_day))


def edit_owner(session: Session, user: User | None, owner_id: int, name: str, user_id: int | None) -> Owner:
    """Another name, or another login. Neither changes what was booked."""
    require(user, "change the owners", Permission.BUSINESS)
    owner = _load(session, owner_id)
    was = owner.name
    name = _checked_name(session, name, owner)
    if user_id is not None:
        if session.get(User, user_id) is None:
            raise NotFound("That login does not exist.")
        if session.scalar(select(Owner.id).where(Owner.user_id == user_id, Owner.id != owner.id)) is not None:
            raise BookkeepingError("That login is another owner's already.")
    if owner.user_id is not None and user_id != owner.user_id:
        owner.tax_rate = None  # typed for their own eyes only (#430), so the next login doesn't get it
    owner.name, owner.user_id = name, user_id
    if name != was:
        owner_accounts.follow_new_name(session, owner, was)
    session.flush()
    audit.log(session, user, "owners.edit", "owners", owner.id, name if name == was else f"{was}, now {name}")
    return owner


def _check_adds_up(new_shares: Sequence[NewShare]) -> None:
    if not new_shares:
        raise BookkeepingError("A business needs at least one owner.")
    if any(new.share <= 0 for new in new_shares):
        raise BookkeepingError("Every owner needs a share above zero. Leave out who is no owner from that day.")
    total = sum(new.share for new in new_shares)
    if total != WHOLE:
        percent = f"{total / HUNDREDTH_OF_A_PERCENT / 100:.2f}"
        raise BookkeepingError(f"The shares have to add up to exactly 100%. They are {percent}% now.")


def _refuse_closed(session: Session, from_day: date) -> None:
    closed = business.closed_through(session)
    if closed is not None and from_day <= closed:
        raise BookkeepingError(
            f"The business year that ended on {_day_words(closed)} is closed with the shares it had. "
            "Pick a day after it."
        )


def _owner_of(session: Session, new: NewShare) -> Owner:
    if new.owner_id is not None:
        return _load(session, new.owner_id)
    typed = " ".join(new.name.split()).casefold()
    known = next((each for each in owner_accounts.all_owners(session) if each.name.casefold() == typed), None)
    if known is not None:
        return known  # someone who left and comes back
    name = _checked_name(session, new.name)
    owner = Owner(key=_free_key(session, name), name=name)
    session.add(owner)
    session.flush()
    return owner


def _checked_name(session: Session, name: str, owner: Owner | None = None) -> str:
    name = " ".join(name.split())
    if not name:
        raise BookkeepingError("Every owner needs a name.")
    others = [each.name.casefold() for each in owner_accounts.all_owners(session) if each is not owner]
    if name.casefold() in others:
        raise BookkeepingError(f"{name} is in the list of owners already, now or from before.")
    return name


def _free_key(session: Session, name: str) -> str:
    """The first name in plain small letters, with a number when it is taken. References print it as one word."""
    word = re.sub(r"[^a-z0-9]", "", name.split()[0].lower())[: KEY_LENGTH - 3] or "owner"
    taken = {owner.key for owner in owner_accounts.all_owners(session)}
    number = 1
    key = word
    while key in taken:
        number += 1
        key = f"{word}{number}"
    return key


def _load(session: Session, owner_id: int) -> Owner:
    owner = session.get(Owner, owner_id)
    if owner is None:
        raise NotFound("That owner does not exist.")
    return owner


def _day_words(day: date) -> str:
    return "the start" if day == SINCE_THE_START else f"{day:%b} {day.day}, {day.year}"
