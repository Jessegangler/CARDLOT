"""The business this CARDLOT belongs to (#428): what reports, invoices and screens call it."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, us_time
from ..errors import BookkeepingError, NotFound
from ..models import (
    Account,
    BusinessProfile,
    Card,
    EntrySource,
    FeedLine,
    JournalEntry,
    JournalLine,
    PeriodLock,
    TaxChange,
    User,
    utcnow,
)
from ..permissions import Permission, require
from . import accounts as acct

FIELDS = ("legal_name", "display_name", "address", "phone", "email", "state", "time_zone", "serial_prefix")
# The post office's letters for the states and Washington, DC.
STATES = frozenset(
    "AK AL AR AZ CA CO CT DC DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY "
    "OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY".split()
)
# What the business is, and how it files its federal income taxes. Neither answer follows from the other: a one-owner
# LLC files on the owner's own return unless it chose to be taxed as a corporation (#514).
LEGAL_STRUCTURES = ("individual", "llc", "partnership", "corporation", "other", "not_sure")
OWNERS_RETURN = "owners_return"
PARTNERSHIP = "partnership"
CORPORATIONS = ("s_corporation", "c_corporation")
UNSURE = ("other", "not_sure")
TAX_TREATMENTS = (OWNERS_RETURN, PARTNERSHIP, *CORPORATIONS, *UNSURE)
TYPE_CHOICES = {"legal_structure": LEGAL_STRUCTURES, "tax_treatment": TAX_TREATMENTS}
# Shown until the owner has typed a name.
NO_NAME = "Your business"
ROW_ID = 1
DEFAULT_SERIAL_PREFIX = "CL"
SERIAL_PREFIX_PATTERN = re.compile(r"[A-Z]{1,5}")
# The reference of the entry that splits a business year's profit starts with this.
PROFIT_SPLIT_REFERENCE = "Profit split "


def profile(session: Session) -> BusinessProfile:
    """The saved details, or an empty set that is not saved."""
    return session.get(BusinessProfile, ROW_ID) or BusinessProfile(
        id=ROW_ID,
        logo_name="",
        first_month=1,
        bank_account_id=0,
        legal_structure="",
        tax_treatment="",
        **dict.fromkeys(FIELDS, ""),
    )


def report_name(session: Session) -> str:
    return profile(session).legal_name or NO_NAME


def known_as(session: Session) -> str:
    """For someone who is asked to join: a new business has a name before it has a legal one."""
    found = profile(session)
    return found.legal_name or found.display_name or NO_NAME


def clock(session: Session) -> int:
    """The business's time zone, as ``us_time`` takes it. Eastern until one is picked."""
    return us_time.ZONES.get(profile(session).time_zone, us_time.EASTERN)


def today(session: Session, now: datetime | None = None) -> date:
    """The day on the business's own clock."""
    return us_time.local(clock(session), now or utcnow()).date()


def first_month(session: Session) -> int:
    """The month the business year starts in. January until another is picked."""
    return profile(session).first_month


def year_of(session: Session, day: date) -> int:
    """The business year ``day`` is in. Year N is the one that starts in calendar year N."""
    return day.year - (day.month < first_month(session))


def year_bounds(session: Session, year: int) -> tuple[date, date]:
    """The first and last day of business year ``year``."""
    month = first_month(session)
    return date(year, month, 1), date(year + 1, month, 1) - timedelta(days=1)


def year_start(session: Session, day: date) -> date:
    """The first day of the business year ``day`` is in."""
    return year_bounds(session, year_of(session, day))[0]


def first_month_fixed_because(session: Session) -> str:
    """Why the first month can't change any more, or "". Closed books and profit splits are cut by it."""
    if session.scalar(select(PeriodLock).limit(1)) is not None:
        return "A month is locked, so the first month of the business year can't change."
    if _split_years(session):
        return "A year's profit is split, so the first month of the business year can't change."
    return ""


def closed_through(session: Session) -> date | None:
    """The last day of the newest business year that is closed: its profit is split, or its last month is locked."""
    closed = {year_bounds(session, year)[1] for year in _split_years(session)}
    for month in session.scalars(select(PeriodLock.month)):
        year_end = year_bounds(session, year_of(session, date.fromisoformat(f"{month}-01")))[1]
        if month == f"{year_end:%Y-%m}":
            closed.add(year_end)
    return max(closed, default=None)


def _split_years(session: Session) -> set[int]:
    """The business years whose profit split stands."""
    references = session.scalars(
        select(JournalEntry.reference).where(
            JournalEntry.source == EntrySource.PARTNER,
            JournalEntry.reference.startswith(PROFIT_SPLIT_REFERENCE),
            JournalEntry.reversed_by_entry_id.is_(None),
        )
    )
    years = [reference.removeprefix(PROFIT_SPLIT_REFERENCE) for reference in references]
    return {int(year) for year in years if year.isdigit()}


def type_fixed_because(session: Session) -> str:
    """Why what the business is can't change any more, or "". "Not sure" can always become an answer."""
    if closed_through(session) is None:
        return ""
    return "A business year is closed, so this can't change here. Ask your accountant what a change means."


def _clean_type(session: Session, row: BusinessProfile, details: dict[str, str | int]) -> dict[str, str]:
    """The two answers on what the business is. One left out or empty keeps the one saved."""
    answers = {}
    for field, choices in TYPE_CHOICES.items():
        was = getattr(row, field)
        answer = details.get(field) or was
        if answer == was:
            continue
        if answer not in choices:
            raise BookkeepingError("Pick what the business is, and how it files its taxes, from the lists.")
        if was and was not in UNSURE and (why := type_fixed_because(session)):
            raise BookkeepingError(why)
        answers[field] = answer
    return answers


def tax_changes(session: Session) -> list[TaxChange]:
    """The days the business files another way from, oldest first."""
    return list(session.scalars(select(TaxChange).order_by(TaxChange.from_day)))


def treatments_between(session: Session, first: date, last: date) -> list[str]:
    """How the business files in these days, in order: more than one when it changed. "" is a question not answered."""
    ways = [profile(session).tax_treatment]
    for change in tax_changes(session):
        if change.from_day <= first:
            ways = [change.treatment]
        elif change.from_day <= last and change.treatment != ways[-1]:
            ways.append(change.treatment)
    return ways


def save_tax_change(session: Session, user: User | None, from_day: date, treatment: str) -> None:
    """The business files another way from ``from_day`` on. The same day again replaces what it said."""
    require(user, "change how the business files its taxes", Permission.BUSINESS)
    if treatment not in TAX_TREATMENTS:
        raise BookkeepingError("Pick how the business files its taxes from the list.")
    if not profile(session).tax_treatment:
        raise BookkeepingError("Answer and save first how the business files its taxes now.")
    _refuse_closed_day(session, from_day)
    [was] = treatments_between(session, from_day, from_day)
    session.merge(TaxChange(from_day=from_day, treatment=treatment))
    session.flush()
    said = f"{from_day}: {_plain(treatment)} (was {_plain(was)})"
    audit.log(session, user, "business.tax_change", "business", ROW_ID, said)


def remove_tax_change(session: Session, user: User | None, from_day: date) -> None:
    """Take back a change that was a mistake: the way from before it goes on."""
    require(user, "change how the business files its taxes", Permission.BUSINESS)
    change = session.get(TaxChange, from_day)
    if change is None:
        raise NotFound("There is no change on that day.")
    _refuse_closed_day(session, from_day)
    session.delete(change)
    session.flush()
    said = f"{from_day}: {_plain(change.treatment)}"
    audit.log(session, user, "business.remove_tax_change", "business", ROW_ID, said)


def _refuse_closed_day(session: Session, day: date) -> None:
    closed = closed_through(session)
    if closed is not None and day <= closed:
        raise BookkeepingError(f"The books are closed through {closed}. Pick a later day.")


def _plain(answer: str) -> str:
    """An answer of TYPE_CHOICES as History says it: "s corporation"."""
    return answer.replace("_", " ")


def bank_account_id(session: Session) -> int:
    """The account the business banks in, or 0 while the books have none."""
    return acct.find_account_id(session, acct.BUSINESS_BANK) or 0


def bank_choices(session: Session) -> list[Account]:
    """The accounts that can be the business bank: not the cash box, PayPal or Venmo, which have their own rules."""
    others = (acct.PAYPAL, acct.VENMO)
    rows = session.scalars(select(Account).where(Account.active).order_by(Account.name))
    return [row for row in rows if row.is_bank and row.name not in others and row.books_as != acct.CASH_ON_HAND]


def bank_fixed_because(session: Session) -> str:
    """Why the business bank can't change any more, or "". Month closes and matching follow it."""
    current = bank_account_id(session)
    for model in (JournalLine, FeedLine):
        if session.scalar(select(model.id).where(model.account_id == current).limit(1)) is not None:
            return "Money is already booked in this bank account, so it can't change."
    return ""


def serial_prefix(session: Session) -> str:
    """What every card number starts with, dash included: "CL-"."""
    return f"{profile(session).serial_prefix or DEFAULT_SERIAL_PREFIX}-"


def save(session: Session, user: User | None, details: dict[str, str | int]) -> BusinessProfile:
    """``first_month`` or ``bank_account_id`` 0 or left out keeps the one saved."""
    require(user, "change the business details", Permission.BUSINESS)
    cleaned = {key: " ".join(details.get(key, "").split()) for key in FIELDS}
    if not cleaned["legal_name"]:
        raise BookkeepingError("The legal name can't be empty: reports print it.")
    cleaned["display_name"] = cleaned["display_name"] or cleaned["legal_name"]
    if cleaned["time_zone"] and cleaned["time_zone"] not in us_time.ZONES:
        raise BookkeepingError("Pick a time zone from the list.")
    cleaned["state"] = cleaned["state"].upper()
    if cleaned["state"] and cleaned["state"] not in STATES:
        raise BookkeepingError("Pick a state from the list.")
    row = profile(session)
    prefix = cleaned["serial_prefix"].upper() or DEFAULT_SERIAL_PREFIX
    if not SERIAL_PREFIX_PATTERN.fullmatch(prefix):
        raise BookkeepingError("Card numbers can start with 1 to 5 letters.")
    was = row.serial_prefix or DEFAULT_SERIAL_PREFIX
    if prefix != was and session.scalar(select(Card.id).limit(1)) is not None:
        raise BookkeepingError(f"Cards are already numbered {was}-, so this can't change.")
    cleaned["serial_prefix"] = prefix if prefix != DEFAULT_SERIAL_PREFIX else ""
    month = details.get("first_month") or row.first_month
    if month != row.first_month and (why := first_month_fixed_because(session)):
        raise BookkeepingError(why)
    cleaned["first_month"] = month
    bank = details.get("bank_account_id")
    if bank and bank != bank_account_id(session):
        if why := bank_fixed_because(session):
            raise BookkeepingError(why)
        if bank not in [account.id for account in bank_choices(session)]:
            raise BookkeepingError("Pick a bank account from the list.")
        cleaned["bank_account_id"] = bank
    cleaned |= _clean_type(session, row, details)
    changed = [
        _plain(key) + (f" (was {_plain(was)})" if key in TYPE_CHOICES and (was := getattr(row, key)) else "")
        for key, value in cleaned.items()
        if getattr(row, key) != value
    ]
    for key, value in cleaned.items():
        setattr(row, key, value)
    session.add(row)
    session.flush()
    if changed:
        audit.log(session, user, "business.save", "business", ROW_ID, ", ".join(changed))
    return row
