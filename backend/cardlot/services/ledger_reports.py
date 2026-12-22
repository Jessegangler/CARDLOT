"""Account Transactions and the Journal Report: the booked entries themselves, by account or one after another
(flowchart B9 C). They back every number on the statements (services/statements.py)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..errors import BookkeepingError, NotFound
from ..models import Account, Contact, JournalEntry, JournalLine, User
from .reports import BOOKED_STATUSES, net_by_account


@dataclass(frozen=True)
class ActivityRow:
    """One booked line. ``related_accounts`` are the other accounts of its entry: where the money went or came from."""

    entry_id: int
    entry_date: date
    contact: str
    description: str
    reference: str
    debit_cents: int
    credit_cents: int
    running_balance_cents: int
    related_accounts: tuple[str, ...]


@dataclass
class AccountActivity:
    """An account between two dates. Balances are debits minus credits."""

    account_id: int
    label: str
    opening_balance_cents: int
    rows: list[ActivityRow] = field(default_factory=list)

    @property
    def debit_cents(self) -> int:
        return sum(row.debit_cents for row in self.rows)

    @property
    def credit_cents(self) -> int:
        return sum(row.credit_cents for row in self.rows)

    @property
    def closing_balance_cents(self) -> int:
        return self.opening_balance_cents + self.debit_cents - self.credit_cents


def account_activity(
    session: Session, account_ids: Sequence[int], date_from: date, date_to: date
) -> list[AccountActivity]:
    """The accounts asked for, or with none asked for every account something was booked to, in chart order."""
    _check_dates(date_from, date_to)
    opening = net_by_account(session, None, date_from - timedelta(days=1))
    accounts = {account.id: account for account in session.scalars(select(Account))}
    for account_id in account_ids:
        if account_id not in accounts:
            raise NotFound(f"Account {account_id} does not exist.")
    contacts = dict(session.execute(select(Contact.id, Contact.name)).tuples().all())
    activities = {
        account.id: AccountActivity(account.id, _label(account), opening.get(account.id, 0))
        for account in sorted(accounts.values(), key=lambda item: (item.code or "", item.name))
        if not account_ids or account.id in account_ids
    }
    balances = {account_id: activity.opening_balance_cents for account_id, activity in activities.items()}
    for entry in reversed(journals(session, date_from, date_to)):
        for line in entry.lines:
            activity = activities.get(line.account_id)
            if activity is None:
                continue
            balances[line.account_id] += line.debit_cents - line.credit_cents
            related = dict.fromkeys(_label(item.account) for item in entry.lines if item.account_id != line.account_id)
            activity.rows.append(
                ActivityRow(
                    entry_id=entry.id,
                    entry_date=entry.entry_date,
                    contact=contacts.get(line.contact_id or entry.contact_id, ""),
                    description=line.description,
                    reference=entry.reference,
                    debit_cents=line.debit_cents,
                    credit_cents=line.credit_cents,
                    running_balance_cents=balances[line.account_id],
                    related_accounts=tuple(related),
                )
            )
    return [activity for activity in activities.values() if activity.rows or account_ids]


def journals(session: Session, date_from: date, date_to: date) -> list[JournalEntry]:
    """Every booked entry in the dates, newest first, its lines and their accounts loaded with it."""
    _check_dates(date_from, date_to)
    return list(
        session.scalars(
            select(JournalEntry)
            .where(JournalEntry.status.in_(BOOKED_STATUSES), JournalEntry.entry_date.between(date_from, date_to))
            .options(selectinload(JournalEntry.lines).joinedload(JournalLine.account))
            .order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
        )
    )


def daily_balances(session: Session, account_id: int, date_from: date, date_to: date) -> list[tuple[date, int]]:
    """The account's balance at the end of each day, for the line on its Bank accounts card."""
    (activity,) = account_activity(session, [account_id], date_from, date_to)
    change_by_day: dict[date, int] = defaultdict(int)
    for row in activity.rows:
        change_by_day[row.entry_date] += row.debit_cents - row.credit_cents
    balance = activity.opening_balance_cents
    balances = []
    for offset in range((date_to - date_from).days + 1):
        day = date_from + timedelta(days=offset)
        balance += change_by_day[day]
        balances.append((day, balance))
    return balances


def usernames(session: Session) -> dict[int | None, str]:
    return {user.id: user.username for user in session.scalars(select(User))}


def _label(account: Account) -> str:
    return f"{account.code} {account.name}" if account.code else account.name


def _check_dates(date_from: date, date_to: date) -> None:
    if date_from > date_to:
        raise BookkeepingError("The start date is after the end date.")
