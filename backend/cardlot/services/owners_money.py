"""What each owner gets (#430): Performance › What each owner gets.

The top of the page is the Profit and Loss for the dates, in seven lines. Each owner's share is cut by the days and
percentages the profit split goes by (periods.shares_between). Only booked entries count, and nothing here books.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, PermissionDenied
from ..models import (
    Account,
    AccountKind,
    BusinessChoice,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    Owner,
    User,
)
from ..money import split_proportional
from ..permissions import Permission, may, require
from . import accounts as acct
from . import business, business_choices, owner_accounts, owners, periods, reports
from .partners import paid_back_words
from .statements import NON_CURRENT_LIABILITY_TYPE, OTHER_INCOME_TYPE

ONLY_OWN_FIGURES = "owners_see_only_their_own"
# The same accounts as "What it takes to sell" on What we kept (frontend, performance/keptLogic.ts).
SELLING_FEES = {acct.MERCHANT_FEES, acct.EBAY_FEES, acct.WHATNOT_FEES}
LONGEST_PERIOD_DAYS = 366


@dataclass
class ProfitLines:
    """From sales down to what was kept. Costs are above zero."""

    sales_cents: int = 0
    card_cost_cents: int = 0
    fees_cents: int = 0
    shipping_cents: int = 0
    other_costs_cents: int = 0
    other_income_cents: int = 0
    kept_cents: int = 0


@dataclass
class OwnerMoney:
    owner_id: int
    name: str
    share: str  # "40%", or "40%, then 50%"
    share_cents: int
    taken_out_cents: int
    paid_back_cents: int
    put_in_cents: int
    still_theirs_cents: int  # on the last day: put in, plus profit, less what was taken out


@dataclass
class OwnersMoney:
    lines: ProfitLines
    owners: list[OwnerMoney]
    drafts: int
    # Profit of days when nobody was down as an owner, and pay-backs that don't say to whom. 0 in someone's own view.
    nobodys_cents: int
    paid_back_to_unknown_cents: int
    note: str  # why the shares are only a way to look at it, or ""
    only_own: bool  # the setting
    sees_everyone: bool


@dataclass
class CashNow:
    """What could be paid out today, by the books. Cards in stock aren't in it: they aren't money yet."""

    money_cents: int
    sales_tax_cents: int
    owed_to_owners_cents: int
    bills_cents: int
    could_pay_out_cents: int


@dataclass
class PayOut:
    """A try: nothing is booked."""

    amount_cents: int
    owners: list[tuple[int, str, int]] = field(default_factory=list)  # id, name, cents
    left_cents: int = 0  # in the bank and in cash, afterwards
    too_much: bool = False  # more than could be paid out now


@dataclass
class _Moved:
    taken_out: int = 0
    put_in: int = 0
    paid_back: int = 0


def owners_money(session: Session, user: User, first: date, last: date) -> OwnersMoney:
    if first > last or (last - first).days >= LONGEST_PERIOD_DAYS:
        raise BookkeepingError("Pick a month, a quarter or a year.")
    seen = _who_they_may_see(session, user)
    shares, nobodys = periods.shares_between(session, first, last)
    moved, unknown = _moved(session, first, last)
    theirs, _ = _still_theirs(session, last)
    listed = [
        OwnerMoney(
            owner_id=owner.id,
            name=owner.name,
            share=owners.words_between(session, owner, first, last) if owner.id in shares else "",
            share_cents=shares.get(owner.id, 0),
            taken_out_cents=moved[owner.id].taken_out,
            paid_back_cents=moved[owner.id].paid_back,
            put_in_cents=moved[owner.id].put_in,
            still_theirs_cents=theirs.get(owner.id, 0),
        )
        for owner in owner_accounts.all_owners(session)
        # Who left before then only shows while something is still theirs.
        if owner.id in shares or theirs.get(owner.id) or moved[owner.id] != _Moved()
    ]
    sees_everyone = seen is None
    drafts = select(func.count(JournalEntry.id)).where(
        JournalEntry.status == EntryStatus.DRAFT, JournalEntry.entry_date.between(first, last)
    )
    return OwnersMoney(
        lines=_profit_lines(session, first, last),
        owners=[each for each in listed if sees_everyone or each.owner_id in seen],
        drafts=session.scalar(drafts) or 0,
        nobodys_cents=nobodys if sees_everyone else 0,
        paid_back_to_unknown_cents=unknown if sees_everyone else 0,
        note=_corporation_note(session, first, last),
        only_own=only_own_figures(session),
        sees_everyone=sees_everyone,
    )


def cash_now(session: Session) -> CashNow:
    """From the books, today. A credit card counts for what is owed on it; a long loan isn't due, so it isn't in it."""
    nets = reports.net_by_account(session, None, business.today(session))
    money = tax = owed = bills = 0
    for account in session.scalars(select(Account)):
        cents = nets.get(account.id, 0)
        if account.is_money_account or account.books_as == acct.CASH_ON_HAND:
            money += cents
        elif account.books_as == acct.SALES_TAX:
            tax -= cents
        elif account.books_as == acct.DUE_TO_MEMBER:
            owed -= cents
        elif account.kind == AccountKind.LIABILITY and account.xero_type != NON_CURRENT_LIABILITY_TYPE:
            bills -= cents
    # A bill paid too much isn't money that can be paid out.
    could = money - sum(max(0, each) for each in (tax, owed, bills))
    return CashNow(money, tax, owed, bills, max(0, could))


def try_pay_out(session: Session, user: User, amount_cents: int) -> PayOut:
    """ "What if we paid out $3,000?", by today's percentages."""
    if amount_cents <= 0:
        raise BookkeepingError("Type an amount above zero.")
    seen = _who_they_may_see(session, user)
    shares = owners.shares_on(session, business.today(session))
    if not shares:
        raise BookkeepingError("Say who owns the business in Settings › My business first.")
    now = cash_now(session)
    ids = sorted(shares)
    split = dict(zip(ids, split_proportional(amount_cents, [shares[each] for each in ids]), strict=True))
    listed = [
        (owner.id, owner.name, split[owner.id])
        for owner in owner_accounts.all_owners(session)
        if owner.id in split and (seen is None or owner.id in seen)
    ]
    return PayOut(amount_cents, listed, now.money_cents - amount_cents, amount_cents > now.could_pay_out_cents)


def only_own_figures(session: Session) -> bool:
    row = session.get(BusinessChoice, ONLY_OWN_FIGURES)
    return bool(row and row.value["on"])


def set_only_own_figures(session: Session, user: User, on: bool) -> None:
    require(user, "say who sees the owners' figures", Permission.BUSINESS)
    said = "each owner sees only their own figures" if on else "every owner sees everyone's figures"
    business_choices.save(session, user, ONLY_OWN_FIGURES, {"on": on}, said)


def _who_they_may_see(session: Session, user: User) -> set[int] | None:
    """The owners whose figures this login may have. None: all of them. Whoever makes the rule isn't bound by it."""
    require(user, "see what each owner gets", Permission.SEE_OWNERS)
    if not only_own_figures(session) or may(user, Permission.BUSINESS):
        return None
    own = set(session.scalars(select(Owner.id).where(Owner.user_id == user.id)))
    if not own:
        raise PermissionDenied(
            "Each owner sees only their own figures, and your login isn't an owner's. The approver can link it in "
            "Settings › My business."
        )
    return own


def _profit_lines(session: Session, first: date, last: date) -> ProfitLines:
    """Every account of the Profit and Loss is in exactly one line, so they add up to its Net Income."""
    nets = reports.net_by_account(session, first, last)
    lines = ProfitLines()
    for account in session.scalars(select(Account).where(Account.kind.in_(reports.PROFIT_AND_LOSS_KINDS))):
        cents = nets.get(account.id, 0)
        lines.kept_cents -= cents
        if account.kind == AccountKind.INCOME and account.xero_type == OTHER_INCOME_TYPE:
            lines.other_income_cents -= cents
        elif account.kind == AccountKind.INCOME:
            lines.sales_cents -= cents
        elif account.books_as in SELLING_FEES:
            lines.fees_cents += cents
        elif account.books_as == acct.SHIPPING_AND_POSTAGE:
            lines.shipping_cents += cents
        elif account.kind == AccountKind.COST:
            lines.card_cost_cents += cents
        else:
            lines.other_costs_cents += cents
    return lines


def _moved(session: Session, first: date, last: date) -> tuple[dict[int, _Moved], int]:
    """What each owner took out, put in and was paid back, and the pay-backs that don't say to whom. Moving a year's
    profit or draws into capital is none of these, and neither are starting balances or an entry that was undone."""
    all_owners = owner_accounts.all_owners(session)
    whose = _owner_by_account(session)
    by_words = {paid_back_words(each.key): each.id for each in all_owners}
    query = (
        select(
            JournalEntry.id,
            JournalEntry.reference,
            JournalLine.account_id,
            Account.books_as.label("books_as"),
            (JournalLine.credit_cents - JournalLine.debit_cents).label("cents"),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(
            JournalEntry.entry_date.between(first, last),
            JournalEntry.status.in_(reports.BOOKED_STATUSES),
            JournalEntry.source != EntrySource.OPENING,
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.reverses_entry_id.is_(None),
            Account.id.in_(whose) | Account.books_as.in_([acct.DUE_TO_MEMBER, reports.RETAINED_EARNINGS]),
        )
    )
    entries = defaultdict(list)
    for line in session.execute(query):
        entries[line.id].append(line)

    moved: dict[int, _Moved] = defaultdict(_Moved)
    unknown = 0
    for lines in entries.values():
        if any(line.books_as == reports.RETAINED_EARNINGS for line in lines):
            continue
        change: dict[int, int] = defaultdict(int)
        for line in lines:
            if line.account_id in whose:
                change[whose[line.account_id]] += line.cents
            elif line.books_as == acct.DUE_TO_MEMBER and line.cents < 0:
                owner_id = by_words.get(line.reference)
                if owner_id is None:
                    unknown -= line.cents
                else:
                    moved[owner_id].paid_back -= line.cents
        for owner_id, cents in change.items():
            if cents > 0:
                moved[owner_id].put_in += cents
            else:
                moved[owner_id].taken_out -= cents
    return moved, unknown


def _still_theirs(session: Session, day: date) -> tuple[dict[int, int], int]:
    """What the business owes its owners by the books: their own accounts, and their part of the profit that wasn't
    split yet. With what nobody was down for, it adds up to those accounts, Retained Earnings and the profit."""
    nets = reports.net_by_account(session, None, day)
    theirs: dict[int, int] = defaultdict(int)
    for account_id, owner_id in _owner_by_account(session).items():
        theirs[owner_id] -= nets.get(account_id, 0)

    left = reports.net_profit_cents(session, None, day)
    left -= nets.get(acct.find_account_id(session, reports.RETAINED_EARNINGS), 0)
    nobodys = 0
    began = session.scalar(
        select(func.min(JournalEntry.entry_date)).where(JournalEntry.status.in_(reports.BOOKED_STATUSES))
    )
    this_year = business.year_of(session, day)
    for year in range(business.year_of(session, began) if began else this_year, this_year + 1):
        if periods.is_split(session, year, day):
            continue
        first, last = business.year_bounds(session, year)
        shares, unowned = periods.shares_between(session, first, min(last, day))
        for owner_id, cents in shares.items():
            theirs[owner_id] += cents
        nobodys += unowned
        left -= sum(shares.values()) + unowned
    # What is left came another way, such as profit from before CARDLOT: by the percentages of that day.
    shares_now = owners.shares_on(session, day)
    ids = sorted(shares_now)
    for owner_id, cents in zip(ids, split_proportional(left, [shares_now[each] for each in ids]), strict=True):
        theirs[owner_id] += cents
    return theirs, nobodys + (0 if ids else left)


def _owner_by_account(session: Session) -> dict[int, int]:
    """Whose each capital and draws account is."""
    by_code = {
        code: owner.id
        for owner in owner_accounts.all_owners(session)
        for code in (owner.capital_code, owner.draws_code)
        if code
    }
    found = session.execute(select(Account.id, Account.code).where(Account.code.in_(by_code)))
    return {account_id: by_code[code] for account_id, code in found}


def _corporation_note(session: Session, first: date, last: date) -> str:
    ways = business.treatments_between(session, first, last)
    if all(way in business.CORPORATIONS for way in ways):
        return (
            "The business is taxed as a corporation, so its profit isn't the owners' until it pays it to them. These "
            "are their parts by percentage."
        )
    return ""
