"""Slows down password guessing (#438), without letting a stranger lock someone out.

Every try is saved, so a restart forgets nothing. After too many wrong ones the next has to wait: a minute, then two,
then four, up to MAX_WAIT. Wrong tries are counted three ways over the last day:

- one login from one address, since it last got in: someone mistyping, or guessing;
- one address, over every login: someone trying a common password on everyone;
- one login, over every address: guessing from many places. This one never holds up an address that got in to that
  login in the last KNOWN_ADDRESS_FOR, so the person themselves can still sign in from their usual place.

https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html, "Login Throttling"
"""

from __future__ import annotations

import ipaddress
import math
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from ..errors import TooManyTries
from ..models import SignInTry, as_utc

FREE_TRIES_PER_LOGIN_AND_ADDRESS = 5
FREE_TRIES_PER_ADDRESS = 20
FREE_TRIES_PER_LOGIN = 50
COUNTED_FOR = timedelta(days=1)
KNOWN_ADDRESS_FOR = timedelta(days=30)
FIRST_WAIT = timedelta(minutes=1)
MAX_WAIT = timedelta(minutes=15)
IPV6_HOME_BITS = 64  # one home or phone has a whole /64, and could use a new address for every guess


def start(session: Session, username: str, address: str) -> SignInTry:
    """Call before checking a password, and commit: refuses when it is too soon, or else saves the try as a wrong one,
    so many at the same moment are all counted. Set ``worked`` on it when the password was right. The answer is the
    same for a login that doesn't exist."""
    login = _shortened(username)
    place = _place(address)
    now = datetime.now(UTC)
    wait = max(_waits(session, login, place, now))
    if wait > timedelta(0):
        minutes = math.ceil(wait / timedelta(minutes=1))
        raise TooManyTries(
            f"Too many wrong passwords. Wait {minutes} minute{'' if minutes == 1 else 's'}, then try again."
        )
    session.execute(delete(SignInTry).where(SignInTry.at < now - KNOWN_ADDRESS_FOR))
    attempt = SignInTry(at=now, username=login, address=place, worked=False)
    session.add(attempt)
    return attempt


def _waits(session: Session, login: str, place: str, now: datetime) -> list[timedelta]:
    this_login = SignInTry.username == login
    this_place = SignInTry.address == place
    last_time_in = session.scalar(
        select(func.max(SignInTry.at)).where(this_login, this_place, SignInTry.worked.is_(True))
    )
    since_then = [SignInTry.at > last_time_in] if last_time_in else []
    waits = [
        _wait(session, now, FREE_TRIES_PER_LOGIN_AND_ADDRESS, this_login, this_place, *since_then),
        _wait(session, now, FREE_TRIES_PER_ADDRESS, this_place),
    ]
    if last_time_in is None or as_utc(last_time_in) < now - KNOWN_ADDRESS_FOR:
        waits.append(_wait(session, now, FREE_TRIES_PER_LOGIN, this_login))
    return waits


def _wait(session: Session, now: datetime, free_tries: int, *which: ColumnElement[bool]) -> timedelta:
    """How long until the next try, given the wrong ones so far."""
    wrong, last = session.execute(
        select(func.count(), func.max(SignInTry.at)).where(
            SignInTry.worked.is_(False), SignInTry.at > now - COUNTED_FOR, *which
        )
    ).one()
    if wrong < free_tries:
        return timedelta(0)
    doublings = min(wrong - free_tries, 10)  # far past MAX_WAIT already
    return as_utc(last) + min(FIRST_WAIT * 2**doublings, MAX_WAIT) - now


def _shortened(username: str) -> str:
    return username.strip().lower()[: SignInTry.username.type.length]


def _place(address: str) -> str:
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return address[: SignInTry.address.type.length]
    if parsed.version == 4:
        return str(parsed)
    if parsed.ipv4_mapped:
        return str(parsed.ipv4_mapped)
    return str(ipaddress.ip_network((parsed.packed, IPV6_HOME_BITS), strict=False))
