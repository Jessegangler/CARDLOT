"""Month-end close, Michigan sales tax quarters and the year-end profit split (flowchart B8).

The app runs the checks; Jesse closes. A locked month cannot change (see ledger.require_open_period).
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import audit
from ..errors import BookkeepingError
from ..models import (
    Channel,
    EntrySource,
    EntryStatus,
    FeedLine,
    FeedLineStatus,
    JournalEntry,
    JournalLine,
    Owner,
    Payout,
    PayoutStatus,
    PeriodLock,
    Sale,
    User,
)
from ..money import dollars, split_proportional
from ..permissions import Permission, require
from . import accounts as acct
from . import business, feeds, ledger, owner_accounts, owners, reports, stock_on_date
from .booking import book
from .ledger import LineInput
from .sale_changes import sale_changes
from .sales import MICHIGAN

OWN_SALE_CHANNELS = (Channel.DIRECT, Channel.IN_PERSON)
MONTHS_PER_QUARTER = 3
# Tax collected on sales, less tax given back on refunds; the Treasury payment is not 'collected'.
# A purchase only has sales tax of ours in it when it is a trade: that is a sale of our cards too.
TAX_COLLECTING_SOURCES = (EntrySource.SALE, EntrySource.REFUND, EntrySource.PURCHASE)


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
        raise BookkeepingError(f"'{month}' is not a month. Use YYYY-MM.") from exc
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
    ebay_held = books.get(acct.account_id(session, acct.EBAY_HOLDS), 0)
    whatnot_held = books.get(acct.account_id(session, acct.WHATNOT_HOLDS), 0)
    owed = -books.get(acct.account_id(session, acct.DUE_TO_MEMBER), 0)
    return [
        CloseCheck(
            "feeds_matched", "Every feed line in the month is matched", unmatched == 0, f"{unmatched} unmatched"
        ),
        CloseCheck(
            "bank_reconciled",
            "Bank statement = books at month end",
            bank_difference == 0,
            "no bank balance for this month end: import the bank statement"
            if bank_difference is None
            else f"difference {dollars(bank_difference)}",
        ),
        CloseCheck("no_drafts", "No drafts dated in the month", drafts == 0, f"{drafts} drafts"),
        CloseCheck(
            "payouts_reconciled",
            "Every payout is booked and matched to its deposit",
            not open_payouts,
            ", ".join(open_payouts) or "all matched",
        ),
        CloseCheck("clearing_empty", "9000 Clearing is empty", clearing == 0, f"{dollars(clearing)} in 9000"),
        CloseCheck(
            "inventory_matches",
            "1290 = cost of unsold cards at month end",
            inventory_books == inventory_cards,
            f"books {dollars(inventory_books)}, cards {dollars(inventory_cards)}",
        ),
        CloseCheck(
            "holds",
            "6045 / 6046 holds reviewed",
            True,
            f"eBay {dollars(ebay_held)}, Whatnot {dollars(whatnot_held)} still held",
            blocking=False,
        ),
        CloseCheck("due_to_member", "2220 Due to Member paid", owed == 0, f"{dollars(owed)} owed", blocking=False),
        *([_profit_split_check(session, year)] if _split_is_due(session, year, last) else []),
    ]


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


@dataclass(frozen=True)
class SalesTaxQuarter:
    quarter: str
    michigan_taxable_cents: int
    out_of_state_cents: int
    shipping_left_out_cents: int
    tax_collected_cents: int
    tax_owed_cents: int


def sales_tax_quarter(session: Session, quarter: str) -> SalesTaxQuarter:
    """B8 B: figures for the Michigan return. eBay and Whatnot are left out (the marketplace collects). A refund comes
    off the quarter it was given in, like the tax given back with it, so a quarter that is over never changes."""
    first, last = _quarter_bounds(quarter)
    sales = session.scalars(
        select(Sale)
        .where(Sale.channel.in_(OWN_SALE_CHANNELS), Sale.sale_date.between(first, last))
        .options(selectinload(Sale.items), selectinload(Sale.pile_items))
    ).all()
    michigan = out_of_state = shipping = 0
    for sale in sales:
        price = sum(item.price_cents for item in [*sale.items, *sale.pile_items])
        shipping += sale.shipping_cents
        if sale.buyer_state == MICHIGAN:
            michigan += price
        else:
            out_of_state += price
    for change in sale_changes(session):
        if change.sale.channel not in OWN_SALE_CHANNELS or not first <= change.day <= last:
            continue
        shipping -= change.shipping_cents
        if change.sale.buyer_state == MICHIGAN:
            michigan -= change.refunded_cents
        else:
            out_of_state -= change.refunded_cents
    tax_account = acct.account_id(session, acct.SALES_TAX)
    michigan += _taxed_trades_cents(session, tax_account, first, last)
    collected = -_net_from(session, tax_account, first, last, sources=TAX_COLLECTING_SOURCES)
    owed = -reports.net_by_account(session, None, last).get(tax_account, 0)
    return SalesTaxQuarter(quarter, michigan, out_of_state, shipping, collected, owed)


def _taxed_trades_cents(session: Session, tax_account: int, first: date, last: date) -> int:
    """What our cards sold for in trades with sales tax. Like the sales above, a draft counts too, and a trade that was
    undone comes off the quarter it was undone in."""
    taxed = select(JournalLine.entry_id).where(JournalLine.account_id == tax_account)
    trades = select(JournalEntry.id).where(
        JournalEntry.source == EntrySource.PURCHASE,
        JournalEntry.channel == Channel.TRADE,
        JournalEntry.id.in_(taxed),
    )
    total = session.scalar(
        select(func.coalesce(func.sum(JournalLine.credit_cents - JournalLine.debit_cents), 0))
        .join(JournalEntry)
        .where(
            JournalLine.account_id == acct.account_id(session, acct.SALE_OF_GOODS),
            JournalEntry.entry_date.between(first, last),
            or_(JournalEntry.id.in_(trades), JournalEntry.reverses_entry_id.in_(trades)),
        )
    )
    return int(total)


def pay_sales_tax(
    session: Session, user: User | None, *, entry_date: date, quarter: str, amount_cents: int
) -> JournalEntry:
    """B8 B: Jesse pays the Treasury. Debit 2230, credit the bank; matched in the feed."""
    require(user, "pay sales tax", Permission.POST)
    if amount_cents <= 0:
        raise BookkeepingError("The payment must be above zero.")
    description = f"Michigan sales tax {quarter}"
    lines = [
        LineInput(acct.account_id(session, acct.SALES_TAX), debit_cents=amount_cents, description=description),
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), credit_cents=amount_cents, description=description),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=description,
        source=EntrySource.EXPENSE,
        lines=lines,
        post_now=True,
    )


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
    totals: dict[int, int] = {}
    for part in _parts_to_split(session, year):
        owner_ids = sorted(part.shares)
        profit = reports.net_profit_cents(session, part.first, part.last)
        shares = split_proportional(profit, [part.shares[owner_id] for owner_id in owner_ids])
        for owner_id, share in zip(owner_ids, shares, strict=True):
            totals[owner_id] = totals.get(owner_id, 0) + share
    return [(owner, totals[owner.id]) for owner in owner_accounts.all_owners(session) if owner.id in totals]


def _parts_to_split(session: Session, year: int) -> list[owners.Part]:
    """The year by its owners. Days before the first owner only matter when there is profit in them."""
    parts = owners.parts(session, *business.year_bounds(session, year))
    return [part for part in parts if part.shares or reports.net_profit_cents(session, part.first, part.last)]


def has_no_split(session: Session, year: int) -> str:
    """Why this business has no profit split at all, or ""."""
    if business.profile(session).tax_treatment in business.CORPORATIONS:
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
    treatment = business.profile(session).tax_treatment
    if not treatment or treatment in business.UNSURE:
        return "Say in Settings › My business how the business files its taxes first. Not sure? Ask your accountant."
    if treatment != business.PARTNERSHIP:
        return "More than one owner, but not filed as a partnership: ask your accountant how to split the profit."
    return ""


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


def _quarter_bounds(quarter: str) -> tuple[date, date]:
    """'2026-Q4' -> (Oct 1, Dec 31)."""
    try:
        year_text, quarter_text = quarter.upper().split("-Q")
        year, number = int(year_text), int(quarter_text)
        if number not in (1, 2, 3, 4):
            raise ValueError(quarter)
    except ValueError as exc:
        raise BookkeepingError(f"'{quarter}' is not a quarter. Use YYYY-Q1 to YYYY-Q4.") from exc
    first_month = (number - 1) * MONTHS_PER_QUARTER + 1
    first, _ = month_bounds(f"{year}-{first_month:02d}")
    _, last = month_bounds(f"{year}-{first_month + MONTHS_PER_QUARTER - 1:02d}")
    return first, last


def _net_from(session: Session, account_id: int, first: date, last: date, sources: tuple[EntrySource, ...]) -> int:
    """Debits minus credits booked by these sources, less what was reversed of them."""
    undone = select(JournalEntry.id).where(JournalEntry.source.in_(sources))
    total = session.scalar(
        select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0))
        .join(JournalEntry)
        .where(
            JournalLine.account_id == account_id,
            JournalEntry.status.in_(reports.BOOKED_STATUSES),
            JournalEntry.entry_date.between(first, last),
            or_(JournalEntry.source.in_(sources), JournalEntry.reverses_entry_id.in_(undone)),
        )
    )
    return int(total)


def _bank_difference_cents(session: Session, bank_id: int, last: date, book_balance_cents: int) -> int | None:
    """The bank's balance at month end minus the books; None when the bank's balance is not known."""
    balance_cents = feeds.bank_balance_at(session, bank_id, last)
    return None if balance_cents is None else balance_cents - book_balance_cents
