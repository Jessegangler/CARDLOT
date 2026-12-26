"""Figures for the bookkeeping dashboard (B11), like the widgets on Xero's business overview.

- Cash in and out: money into and out of the money accounts (bank, PayPal, Venmo, cash) per month.
- Profit and loss: income, costs and net profit for this month and the business year to date.
- Sales by channel: this year's income split by where it was sold (eBay, Whatnot, direct, in person).
- Account watchlist: the accounts Jesse checks most, with this month and the year to date.
- Reconcile tasks: every money account and how many statement lines it still needs reconciled (Xero's Tasks card).

Only booked entries (posted, reconciled, locked) count, as in the reports.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Account, AccountKind, Channel, FeedLine, FeedLineStatus, JournalEntry, JournalLine
from . import accounts as acct
from . import business, selling_places
from .chart import MONEY_ACCOUNT_TYPES, XERO_BANK_TYPE
from .reports import BOOKED_STATUSES, CREDIT_NATURE_KINDS, net_by_account

MONTHS_OF_CASH_FLOW = 6
PREVIEW_LINES = 3  # statement lines shown under each bank account on the Tasks card

# The watchlist, in the order shown. Like Xero's "Show on dashboard watchlist" accounts, chosen for a card business:
# what the cards on hand cost, what sold, what they cost, and the two biggest selling costs.
WATCHLIST_CODES = (
    acct.CARD_INVENTORY,
    acct.SALE_OF_GOODS,
    acct.COST_OF_GOODS_SOLD,
    acct.EBAY_FEES,
    acct.SHIPPING_AND_POSTAGE,
    acct.SALES_TAX,
)

# Sales channels in the order shown; "none" (entries with no channel) and trades are left out.
SALES_CHANNELS = (Channel.EBAY, Channel.WHATNOT, Channel.DIRECT, Channel.IN_PERSON, Channel.CONSIGNMENT)


@dataclass(frozen=True)
class CashMonth:
    month: str  # "2026-12"
    money_in_cents: int
    money_out_cents: int


@dataclass(frozen=True)
class ProfitFigures:
    income_cents: int
    cost_of_sales_cents: int
    expenses_cents: int
    net_profit_cents: int


@dataclass(frozen=True)
class WatchedAccount:
    account_id: int
    code: str | None
    name: str
    month_cents: int
    ytd_cents: int


@dataclass(frozen=True)
class StatementLinePreview:
    line_date: date
    description: str
    amount_cents: int


@dataclass(frozen=True)
class ReconcileTask:
    account_id: int
    name: str
    bank_account_number: str
    lines_to_reconcile: int
    # The oldest few lines still to reconcile, so the Tasks card can show a taste of a long list.
    first_lines: list[StatementLinePreview]


@dataclass(frozen=True)
class Dashboard:
    cash_flow: list[CashMonth]
    profit_this_month: ProfitFigures
    profit_year_to_date: ProfitFigures
    sales_by_channel: dict[str, int]
    watchlist: list[WatchedAccount]
    reconcile_tasks: list[ReconcileTask]


def dashboard(session: Session, today: date) -> Dashboard:
    month_start = today.replace(day=1)
    year_start = business.year_start(session, today)
    kinds = {account_id: kind for account_id, kind in session.execute(select(Account.id, Account.kind))}
    month_net = net_by_account(session, month_start, today)
    year_net = net_by_account(session, year_start, today)
    return Dashboard(
        cash_flow=cash_flow(session, today),
        profit_this_month=_profit(month_net, kinds),
        profit_year_to_date=_profit(year_net, kinds),
        sales_by_channel=sales_by_channel(session, year_start, today, kinds),
        watchlist=_watchlist(session, month_net, year_net),
        reconcile_tasks=reconcile_tasks(session),
    )


def reconcile_tasks(session: Session) -> list[ReconcileTask]:
    """Every active money account with how many statement lines it has still to reconcile, most lines first.
    Accounts with none are listed too ("Reconcile 0 items"): the Tasks card is also the way into Reconcile."""
    rows = session.execute(
        select(Account.id, Account.name, Account.bank_account_number, func.count(FeedLine.id))
        .outerjoin(FeedLine, (FeedLine.account_id == Account.id) & (FeedLine.status == FeedLineStatus.UNMATCHED))
        .where(Account.xero_type.in_(MONEY_ACCOUNT_TYPES), Account.active.is_(True))
        .group_by(Account.id, Account.name, Account.bank_account_number)
        .order_by(func.count(FeedLine.id).desc(), Account.name)
    )
    first_lines = _first_unmatched_lines(session)
    return [
        ReconcileTask(account_id, name, number or "", count, first_lines.get(account_id, []))
        for account_id, name, number, count in rows
    ]


def _first_unmatched_lines(session: Session) -> dict[int, list[StatementLinePreview]]:
    """The oldest PREVIEW_LINES unmatched statement lines of each account."""
    place = (
        func.row_number()
        .over(partition_by=FeedLine.account_id, order_by=(FeedLine.line_date, FeedLine.id))
        .label("place")
    )
    ranked = (
        select(FeedLine.account_id, FeedLine.line_date, FeedLine.description, FeedLine.amount_cents, place)
        .where(FeedLine.status == FeedLineStatus.UNMATCHED)
        .subquery()
    )
    rows = session.execute(
        select(ranked.c.account_id, ranked.c.line_date, ranked.c.description, ranked.c.amount_cents)
        .where(ranked.c.place <= PREVIEW_LINES)
        .order_by(ranked.c.account_id, ranked.c.place)
    )
    lines: dict[int, list[StatementLinePreview]] = {}
    for account_id, line_date, description, amount_cents in rows:
        lines.setdefault(account_id, []).append(StatementLinePreview(line_date, description, amount_cents))
    return lines


def cash_flow(session: Session, today: date) -> list[CashMonth]:
    """Money in (debits) and out (credits) of the money accounts per month, oldest first, ending with this month.

    Transfers between two money accounts show on both sides, as they do in Xero's cash in and out. A credit
    card isn't money of ours: what is bought on it counts here once the card is paid off.
    """
    months = _last_months(today, MONTHS_OF_CASH_FLOW)
    rows = session.execute(
        select(JournalEntry.entry_date, func.sum(JournalLine.debit_cents), func.sum(JournalLine.credit_cents))
        .join(JournalEntry)
        .join(Account)
        .where(
            Account.xero_type == XERO_BANK_TYPE,
            JournalEntry.status.in_(BOOKED_STATUSES),
            JournalEntry.entry_date >= date.fromisoformat(f"{months[0]}-01"),
            JournalEntry.entry_date <= today,
        )
        .group_by(JournalEntry.entry_date)
    )
    money_in = dict.fromkeys(months, 0)
    money_out = dict.fromkeys(months, 0)
    for entry_date, debits, credits in rows:
        month = f"{entry_date:%Y-%m}"
        money_in[month] += int(debits or 0)
        money_out[month] += int(credits or 0)
    return [CashMonth(month, money_in[month], money_out[month]) for month in months]


def _profit(net: dict[int, int], kinds: dict[int, AccountKind]) -> ProfitFigures:
    def total(kind: AccountKind) -> int:
        sign = -1 if kind in CREDIT_NATURE_KINDS else 1
        return sign * sum(amount for account_id, amount in net.items() if kinds[account_id] == kind)

    income, cost, expenses = total(AccountKind.INCOME), total(AccountKind.COST), total(AccountKind.EXPENSE)
    return ProfitFigures(income, cost, expenses, income - cost - expenses)


def sales_by_channel(
    session: Session, date_from: date, date_to: date, kinds: dict[int, AccountKind] | None = None
) -> dict[str, int]:
    """Income per sales channel (eBay, Whatnot, direct, in person) between the two dates, in cents."""
    if kinds is None:
        kinds = {account_id: kind for account_id, kind in session.execute(select(Account.id, Account.kind))}
    sales = {}
    own_places = [place.channel for place in selling_places.places(session)]
    for channel in (*SALES_CHANNELS, *own_places):
        net = net_by_account(session, date_from, date_to, channel)
        sales[channel.value] = -sum(
            amount for account_id, amount in net.items() if kinds[account_id] == AccountKind.INCOME
        )
    for channel in (Channel.CONSIGNMENT, *own_places):  # shown only once something sold there
        if not sales[channel.value]:
            del sales[channel.value]
    return sales


def _watchlist(session: Session, month_net: dict[int, int], year_net: dict[int, int]) -> list[WatchedAccount]:
    by_code = {
        account.books_as: account
        for account in session.scalars(select(Account).where(Account.books_as.in_(WATCHLIST_CODES)))
    }
    watched = []
    for code in WATCHLIST_CODES:
        account = by_code.get(code)
        if account is None:
            continue
        sign = -1 if account.kind in CREDIT_NATURE_KINDS else 1
        watched.append(
            WatchedAccount(
                account.id,
                account.code or "",
                account.name,
                sign * month_net.get(account.id, 0),
                sign * year_net.get(account.id, 0),
            )
        )
    return watched


def _last_months(today: date, count: int) -> list[str]:
    """The ``count`` months ending with today's, oldest first, as "YYYY-MM"."""
    months = []
    year, month = today.year, today.month
    for _ in range(count):
        months.append(f"{year}-{month:02d}")
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return months[::-1]
