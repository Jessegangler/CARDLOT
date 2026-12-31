"""Month-end close and the year-end profit split (flowchart B8).

The app runs the checks; Jesse closes. A locked month cannot change (see ledger.require_open_period).
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import (
    EntrySource,
    EntryStatus,
    FeedLine,
    FeedLineStatus,
    JournalEntry,
    Owner,
    Payout,
    PayoutStatus,
    PeriodLock,
    User,
)
from ..money import dollars, split_proportional
from ..permissions import Permission, require
from . import accounts as acct
from . import business, features, feeds, ledger, owner_accounts, owners, reports, stock_on_date, tax_filing
from .booking import book
from .ledger import LineInput


@dataclass(frozen=True)
class CloseCheck:
    key: str
    label: str
    ok: bool
    detail: str
    blocking: bool = True


def month_bounds(month: str) -> tuple[date, date]:
    """'2026-12' -> (Dec 1, Dec 31)."""
    try:
        year, month_number = (int(part) for part in month.split("-"))
        last_day = calendar.monthrange(year, month_number)[1]
    except (ValueError, calendar.IllegalMonthError) as exc:
        raise BookkeepingError(f"'{month}' is not a month. Give it as a year and a month, such as 2026-12.") from exc
    return date(year, month_number, 1), date(year, month_number, last_day)


def close_checks(session: Session, month: str) -> list[CloseCheck]:
    """B8 A, computed live. Every blocking check must be green before the month can be locked."""
    first, last = month_bounds(month)
    unmatched = session.scalar(
        select(func.count(FeedLine.id)).where(
            FeedLine.status == FeedLineStatus.UNMATCHED, FeedLine.line_date.between(first, last)
        )
    )
    drafts = session.scalar(
        select(func.count(JournalEntry.id)).where(
            JournalEntry.status == EntryStatus.DRAFT, JournalEntry.entry_date.between(first, last)
        )
    )
    open_payouts = session.scalars(
        select(Payout.payout_ref).where(
            Payout.deposit_date.between(first, last), Payout.status != PayoutStatus.RECONCILED
        )
    ).all()
    year = business.year_of(session, last)
    books = reports.net_by_account(session, None, last)
    clearing = books.get(acct.account_id(session, acct.CLEARING), 0)
    inventory_books = books.get(acct.account_id(session, acct.CARD_INVENTORY), 0)
    inventory_cards = stock_on_date.stock_on(session, last).cost_cents
    bank_id = acct.account_id(session, acct.BUSINESS_BANK)
    bank_difference = _bank_difference_cents(session, bank_id, last, books.get(bank_id, 0))
    owed = -books.get(acct.account_id(session, acct.DUE_TO_MEMBER), 0)
    return [
        CloseCheck(
            "feeds_matched",
            "Every line on the bank statement is matched",
            unmatched == 0,
            f"{unmatched} still to match, under Reconcile",
        ),
        CloseCheck(
            "bank_reconciled",
            "The books agree with the bank statement at month end",
            bank_difference == 0,
            "no bank balance for this month end: import the bank statement"
            if bank_difference is None
            else f"difference {dollars(bank_difference)}",
        ),
        CloseCheck("no_drafts", "No drafts are left in the month", drafts == 0, f"{drafts} still to post or delete"),
        CloseCheck(
            "payouts_reconciled",
            "Every payout is booked and matched to its deposit",
            not open_payouts,
            ", ".join(open_payouts) or "all matched",
        ),
        CloseCheck("clearing_empty", "Clearing is empty", clearing == 0, f"{dollars(clearing)} still to sort out"),
        CloseCheck(
            "inventory_matches",
            "The books and your cards agree on what the unsold cards cost",
            inventory_books == inventory_cards,
            f"books {dollars(inventory_books)}, cards {dollars(inventory_cards)}",
        ),
        *_holds_check(session, books),
        CloseCheck(
            "due_to_member",
            "Owners are paid back what they paid for the business",
            owed == 0,
            f"{dollars(owed)} owed",
            blocking=False,
        ),
        *([_profit_split_check(session, year)] if _split_is_due(session, year, last) else []),
    ]


def _holds_check(session: Session, books: dict[int, int]) -> list[CloseCheck]:
    """A reminder of what eBay and Whatnot still hold back. One the business doesn't use (#492) is named only while
    money is held there."""
    off = features.turned_off(session)
    codes, held = [], []
    for feature, name, code in (("ebay", "eBay", acct.EBAY_HOLDS), ("whatnot", "Whatnot", acct.WHATNOT_HOLDS)):
        cents = books.get(acct.account_id(session, code), 0)
        if feature not in off or cents:
            codes.append(code)
            held.append(f"{name} {dollars(cents)}")
    if not held:
        return []
    label = f"{' / '.join(codes)} holds reviewed"
    return [CloseCheck("holds", label, True, f"{', '.join(held)} still held", blocking=False)]


def _split_is_due(session: Session, year: int, last: date) -> bool:
    if last != business.year_bounds(session, year)[1]:
        return False
    return _standing_split(session, year) is not None or not has_no_split(session, year)


def _profit_split_check(session: Session, year: int) -> CloseCheck:
    """The split is dated the year's last day, so it has to be in the books before that month is locked. Only a
    reminder: a year can also be closed without it."""
    first, year_end = business.year_bounds(session, year)
    profit = reports.net_profit_cents(session, first, year_end)
    split = _standing_split(session, year)
    if split is None:
        ok = profit == 0
        to_do = why_no_split(session, year) or f"not split yet: do it in Tax time, before you lock {year_end:%B}"
        detail = "nothing to split" if ok else to_do
    else:
        retained_id = acct.account_id(session, reports.RETAINED_EARNINGS)
        shared = sum(line.debit_cents - line.credit_cents for line in split.lines if line.account_id == retained_id)
        ok = shared == profit
        detail = f"{dollars(shared)} split" + ("" if ok else f", but the profit is now {dollars(profit)}")
    return CloseCheck("profit_split", f"{year} profit split between the partners", ok, detail, blocking=False)


def lock_month(session: Session, user: User | None, month: str) -> PeriodLock:
    require(user, "lock a month", Permission.POST)
    failing = [check.label for check in close_checks(session, month) if check.blocking and not check.ok]
    if failing:
        raise BookkeepingError("Cannot lock: " + "; ".join(failing))
    if session.scalars(select(PeriodLock).where(PeriodLock.month == month)).first():
        raise BookkeepingError(f"{month} is already locked.")
    lock = PeriodLock(month=month, locked_by_id=user.id)
    session.add(lock)
    session.flush()
    audit.log(session, user, "period.lock", "period", month)
    return lock


def unlock_month(session: Session, user: User | None, month: str, reason: str) -> None:
    """B8 A: only Jesse unlocks, with a reason in the audit log."""
    require(user, "unlock a month", Permission.POST)
    if not reason.strip():
        raise BookkeepingError("Unlocking needs a reason.")
    lock = session.scalars(select(PeriodLock).where(PeriodLock.month == month)).first()
    if lock is None:
        raise BookkeepingError(f"{month} is not locked.")
    session.delete(lock)
    session.flush()
    audit.log(session, user, "period.unlock", "period", month, reason.strip())


def _standing_split(session: Session, year: int) -> JournalEntry | None:
    """The year's profit split, unless it was reversed."""
    return session.scalars(
        select(JournalEntry).where(
            JournalEntry.source == EntrySource.PARTNER,
            JournalEntry.reference == _split_reference(year),
            JournalEntry.reversed_by_entry_id.is_(None),
        )
    ).first()


def _split_reference(year: int) -> str:
    return f"{business.PROFIT_SPLIT_REFERENCE}{year}"


def owners_shares(session: Session, year: int) -> list[tuple[Owner, int]]:
    """The year's profit or loss over its owners, to the cent. When the shares changed during the year, each part's own
    profit goes by the shares it had. The odd cent goes to the largest share, and of equal ones to the owner who was
    added first."""
    totals, _ = shares_between(session, *business.year_bounds(session, year))
    return [(owner, totals[owner.id]) for owner in owner_accounts.all_owners(session) if owner.id in totals]


def shares_between(session: Session, first: date, last: date) -> tuple[dict[int, int], int]:
    """The profit or loss of those days by owner id, and what came in on days when nobody was down as an owner."""
    totals: dict[int, int] = {}
    nobodys = 0
    for part in owners.parts(session, first, last):
        owner_ids = sorted(part.shares)
        profit = reports.net_profit_cents(session, part.first, part.last)
        if not owner_ids:
            nobodys += profit
        shares = split_proportional(profit, [part.shares[owner_id] for owner_id in owner_ids])
        for owner_id, share in zip(owner_ids, shares, strict=True):
            totals[owner_id] = totals.get(owner_id, 0) + share
    return totals, nobodys


def is_split(session: Session, year: int, day: date) -> bool:
    """Whether the year's profit was in the owners' accounts by ``day``."""
    split = _standing_split(session, year)
    return split is not None and split.entry_date <= day


def _parts_to_split(session: Session, year: int) -> list[owners.Part]:
    """The year by its owners. Days before the first owner only matter when there is profit in them."""
    parts = owners.parts(session, *business.year_bounds(session, year))
    return [part for part in parts if part.shares or reports.net_profit_cents(session, part.first, part.last)]


def has_no_split(session: Session, year: int) -> str:
    """Why this business has no profit split at all, or ""."""
    ways = business.treatments_between(session, *business.year_bounds(session, year))
    if all(way in business.CORPORATIONS for way in ways):
        return "A corporation doesn't split its profit between the owners this way. Ask your accountant."
    if len({owner_id for part in _parts_to_split(session, year) for owner_id in part.shares}) == 1:
        return "The business has one owner, so there is no profit to split."
    return ""


def why_no_split(session: Session, year: int) -> str:
    """Why the year's profit can't be split now, or "". Nothing is guessed: the wrong split is wrong on a tax return."""
    if why := has_no_split(session, year):
        return why
    parts = _parts_to_split(session, year)
    if not parts:
        return "Say who owns the business in Settings › My business first."
    if unowned := next((part for part in parts if not part.shares), None):
        return (
            f"There is profit or loss from {unowned.first} to {unowned.last}, when nobody was down as an owner. "
            "Say in Settings › My business who owned the business then."
        )
    return tax_filing.filing(session, year).review


def split_year_profit(session: Session, user: User | None, year: int) -> JournalEntry:
    """B6 C / B8 C: the year's profit or loss to the owners' capital accounts by their shares (via 3000 Retained
    Earnings), and each owner's draws closed into their capital. Dated the business year's last day, so it comes before
    locking that month."""
    require(user, "split the year's profit", Permission.POST)
    if why := why_no_split(session, year):
        raise BookkeepingError(why)
    first, year_end = business.year_bounds(session, year)
    if _standing_split(session, year) is not None:
        raise BookkeepingError(f"The {year} profit is already split. Reverse that entry first to split it again.")
    december = ledger.month_key(year_end)
    if session.scalars(select(PeriodLock).where(PeriodLock.month == december)).first():
        raise BookkeepingError(
            f"{year_end:%B %Y} is locked, and the split is dated {year_end:%b} {year_end.day}. Unlock it in "
            "Month-end close, split the profit, then lock it again."
        )
    profit = reports.net_profit_cents(session, first, year_end)
    retained_id = acct.account_id(session, reports.RETAINED_EARNINGS)
    lines = [
        LineInput(retained_id, debit_cents=max(profit, 0), credit_cents=max(-profit, 0), description=f"{year} profit")
    ]
    year_totals = reports.net_by_account(session, None, year_end)
    shares = {owner.id: share for owner, share in owners_shares(session, year)}
    for owner in owner_accounts.all_owners(session):
        share = shares.get(owner.id, 0)
        draws = year_totals.get(acct.find_account_id(session, owner.draws_code), 0)
        if owner.id not in shares and draws <= 0:
            continue  # they had left before the year began
        capital_id = owner_accounts.capital_account_id(session, owner)
        lines.append(
            LineInput(
                capital_id,
                credit_cents=max(share, 0),
                debit_cents=max(-share, 0),
                description=f"{year} profit share {owner.key}",
            )
        )
        draws_id = owner_accounts.draws_account_id(session, owner)
        if draws > 0:
            lines += [
                LineInput(capital_id, debit_cents=draws, description=f"{year} draws closed {owner.key}"),
                LineInput(draws_id, credit_cents=draws, description=f"{year} draws closed {owner.key}"),
            ]
    return book(
        session,
        user,
        entry_date=year_end,
        reference=_split_reference(year),
        source=EntrySource.PARTNER,
        lines=lines,
        post_now=True,
    )


def _bank_difference_cents(session: Session, bank_id: int, last: date, book_balance_cents: int) -> int | None:
    """The bank's balance at month end minus the books; None when the bank's balance is not known."""
    balance_cents = feeds.bank_balance_at(session, bank_id, last)
    return None if balance_cents is None else balance_cents - book_balance_cents
