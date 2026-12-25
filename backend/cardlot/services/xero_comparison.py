"""Compare with Xero (issue #140): what each account holds in Xero and in CARDLOT on the same day, so the switch away
from Xero is only made once both agree to the cent.

The Xero side is its Journal Report, from the first day of the books to the day to compare, added up by account.
Nothing is saved: importing the file would put its last month in the books twice.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy.orm import Session

from ..errors import ImportRefused
from ..imports.xero_journals import XeroJournal, XeroLine
from ..models import Account, User
from ..permissions import Permission, require
from . import go_live
from .ledger_reports import account_activity
from .reports import net_by_account

NOTHING_CHANGED = "Nothing was compared or saved."


# The day, reference and amount (debits minus credits) of one line.
_Entry = tuple[date, str, int]


@dataclass(frozen=True)
class ComparedEntry:
    """One line of the last month, on either side. ``has_match``: the other side has one of the same amount."""

    entry_date: date
    reference: str
    amount_cents: int
    has_match: bool


@dataclass(frozen=True)
class SideTotals:
    """Debits minus credits: up to the end day, and in its month alone."""

    balance_cents: int = 0
    month_cents: int = 0


@dataclass
class AccountComparison:
    """An account on both sides. One that only one side has is still listed, with ``in_xero`` or ``in_cardlot`` off."""

    code: str
    name: str
    in_xero: bool
    in_cardlot: bool
    xero: SideTotals
    cardlot: SideTotals
    xero_entries: list[ComparedEntry] = field(default_factory=list)
    cardlot_entries: list[ComparedEntry] = field(default_factory=list)

    @property
    def difference_cents(self) -> int:
        return self.cardlot.balance_cents - self.xero.balance_cents

    @property
    def month_difference_cents(self) -> int:
        return self.cardlot.month_cents - self.xero.month_cents

    @property
    def matches(self) -> bool:
        return self.difference_cents == 0 and self.month_difference_cents == 0


@dataclass(frozen=True)
class XeroComparison:
    month_from: date
    date_to: date
    first_journal_date: date
    last_journal_date: date
    accounts: list[AccountComparison]


@dataclass(frozen=True)
class _XeroLineOnDay:
    """A line of the Journal Report with the day and title of its journal."""

    entry_date: date
    reference: str
    line: XeroLine

    @property
    def amount_cents(self) -> int:
        return self.line.debit_cents - self.line.credit_cents


def compare(
    session: Session, user: User | None, rows: list[list[object]], date_from: date, date_to: date
) -> XeroComparison:
    """``date_from`` and ``date_to`` are the dates the Journal Report was run for: the first day of the books, and the
    day to compare. Accounts that differ come first."""
    require(user, "compare with Xero", Permission.SET_UP_BOOKS)
    journals = go_live.read_journal_report(rows, (date_from, date_to), NOTHING_CHANGED)
    dates = [journal.journal_date for journal in journals if journal.journal_date]
    month_from = date_to.replace(day=1)
    if not dates or max(dates) < month_from:
        last = f"stops at {max(dates):%b %d, %Y}" if dates else "has no dated journals"
        raise ImportRefused(
            f"The file {last}, before the month you are comparing ({date_to:%B %Y}). Is it an older export? "
            f"{NOTHING_CHANGED}"
        )
    accounts = _compare_accounts(session, journals, month_from, date_to)
    return XeroComparison(
        month_from=month_from,
        date_to=date_to,
        first_journal_date=min(dates),
        last_journal_date=max(dates),
        accounts=sorted(accounts, key=lambda account: (account.matches, account.code or "", account.name)),
    )


def _compare_accounts(
    session: Session, journals: list[XeroJournal], month_from: date, date_to: date
) -> list[AccountComparison]:
    lookup = go_live.account_lookup(session)
    in_chart: dict[int, Account] = {account.id: account for account in lookup.values()}
    known: dict[int, list[_XeroLineOnDay]] = {}
    only_in_xero: dict[tuple[str, str], list[_XeroLineOnDay]] = {}
    for journal in journals:
        for line in journal.lines:
            if line.debit_cents == line.credit_cents:
                continue  # Xero lists some lines of 0.00; importing leaves them out too
            item = _XeroLineOnDay(journal.journal_date, f"Xero journal {journal.journal_id}: {journal.title}", line)
            account = go_live.find_account(lookup, line)
            if account is not None:
                known.setdefault(account.id, []).append(item)
            else:
                # Xero may rename an account; its code stays, so a code is one account whatever its name was.
                key = (line.account_code, "") if line.account_code else ("", line.account_name)
                only_in_xero.setdefault(key, []).append(item)

    balances = net_by_account(session, None, date_to)
    month = net_by_account(session, month_from, date_to)
    month_entries = {
        activity.account_id: [
            (row.entry_date, row.reference, row.debit_cents - row.credit_cents) for row in activity.rows
        ]
        for activity in account_activity(session, [], month_from, date_to)
    }
    compared = [
        _comparison(
            in_chart[account_id].code or "",
            in_chart[account_id].name,
            known.get(account_id, []),
            SideTotals(balances.get(account_id, 0), month.get(account_id, 0)),
            month_entries.get(account_id, []),
            month_from,
        )
        for account_id in known.keys() | balances.keys() | month.keys()
    ]
    for (code, _), items in only_in_xero.items():
        account = _comparison(code, items[-1].line.account_name, items, SideTotals(), [], month_from)
        account.in_cardlot = False
        compared.append(account)
    return compared


def _comparison(
    code: str,
    name: str,
    xero_lines: list[_XeroLineOnDay],
    cardlot: SideTotals,
    cardlot_entries: list[_Entry],
    month_from: date,
) -> AccountComparison:
    this_month = [
        (item.entry_date, item.reference, item.amount_cents) for item in xero_lines if item.entry_date >= month_from
    ]
    comparison = AccountComparison(
        code=code,
        name=name,
        in_xero=bool(xero_lines),
        in_cardlot=True,
        xero=SideTotals(sum(item.amount_cents for item in xero_lines), sum(amount for _, _, amount in this_month)),
        cardlot=cardlot,
    )
    if not comparison.matches:
        comparison.xero_entries = _mark_matches(this_month, cardlot_entries)
        comparison.cardlot_entries = _mark_matches(cardlot_entries, this_month)
    return comparison


def _mark_matches(entries: list[_Entry], other_side: list[_Entry]) -> list[ComparedEntry]:
    """Each amount on the other side can match one entry, so something entered twice shows once as not matched."""
    left = Counter(amount for _, _, amount in other_side)
    marked = []
    for entry_date, reference, amount in sorted(entries):
        has_match = left[amount] > 0
        left[amount] -= has_match
        marked.append(ComparedEntry(entry_date, reference, amount, has_match))
    return marked
