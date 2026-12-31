"""Account Transactions and the Journal Report: the booked entries themselves, by account or one after another
(flowchart B9 C). They back every number on the statements (services/statements.py)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import ColumnElement, Row, func, select
from sqlalchemy.orm import Session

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
            raise NotFound(
                "This account isn't in the chart of accounts any more. Nothing was changed. Load this page again."
            )
    activities = {
        account.id: AccountActivity(account.id, _label(account), opening.get(account.id, 0))
        for account in sorted(accounts.values(), key=lambda item: (item.code or "", item.name))
        if not account_ids or account.id in account_ids
    }
    contacts = dict(session.execute(select(Contact.id, Contact.name)).all())
    labels = {account.id: _label(account) for account in accounts.values()}
    accounts_of_entry = _accounts_by_entry(session, account_ids, date_from, date_to)
    balances = {account_id: activity.opening_balance_cents for account_id, activity in activities.items()}
    lines = (
        select(
            JournalLine.account_id,
            JournalLine.entry_id,
            JournalEntry.entry_date,
            func.coalesce(JournalLine.contact_id, JournalEntry.contact_id).label("contact_id"),
            JournalLine.description,
            JournalEntry.reference,
            JournalLine.debit_cents,
            JournalLine.credit_cents,
        )
        .join(JournalEntry)
        .where(*_booked_between(date_from, date_to))
        .order_by(JournalEntry.entry_date, JournalEntry.id, JournalLine.id)
    )
    if account_ids:
        lines = lines.where(JournalLine.account_id.in_(account_ids))
    for line in session.execute(lines):
        balances[line.account_id] += line.debit_cents - line.credit_cents
        activities[line.account_id].rows.append(
            ActivityRow(
                entry_id=line.entry_id,
                entry_date=line.entry_date,
                contact=contacts.get(line.contact_id, ""),
                description=line.description,
                reference=line.reference,
                debit_cents=line.debit_cents,
                credit_cents=line.credit_cents,
                running_balance_cents=balances[line.account_id],
                related_accounts=tuple(
                    dict.fromkeys(
                        labels[other] for other in accounts_of_entry[line.entry_id] if other != line.account_id
                    )
                ),
            )
        )
    return [activity for activity in activities.values() if activity.rows or account_ids]


def _accounts_by_entry(
    session: Session, account_ids: Sequence[int], date_from: date, date_to: date
) -> defaultdict[int, list[int]]:
    """Per entry on the accounts asked for, every account it was booked to, in the order of its lines."""
    accounts_of_entry = defaultdict(list)
    booked = (
        select(JournalLine.entry_id, JournalLine.account_id)
        .join(JournalEntry)
        .where(*_booked_between(date_from, date_to))
        .group_by(JournalLine.entry_id, JournalLine.account_id)
        .order_by(func.min(JournalLine.id))
    )
    if account_ids:
        on_them = select(JournalLine.entry_id).where(JournalLine.account_id.in_(account_ids))
        booked = booked.where(JournalLine.entry_id.in_(on_them))
    for entry_id, account_id in session.execute(booked):
        accounts_of_entry[entry_id].append(account_id)
    return accounts_of_entry


@dataclass(frozen=True)
class ReportedJournal:
    """A booked entry with its lines, as ``lines_by_entry`` gives them."""

    entry: JournalEntry
    lines: Sequence[Row]

    @property
    def debit_total_cents(self) -> int:
        return sum(line.debit_cents for line in self.lines)

    @property
    def credit_total_cents(self) -> int:
        return sum(line.credit_cents for line in self.lines)


def journals(session: Session, date_from: date, date_to: date) -> list[ReportedJournal]:
    """Every booked entry in the dates, newest first."""
    _check_dates(date_from, date_to)
    wanted = _booked_between(date_from, date_to)
    lines = lines_by_entry(session, *wanted)
    entries = session.scalars(
        select(JournalEntry).where(*wanted).order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
    )
    return [ReportedJournal(entry, lines[entry.id]) for entry in entries]


def lines_by_entry(session: Session, *entries: ColumnElement[bool]) -> defaultdict[int, list[Row]]:
    """The lines of the entries that meet these conditions, with their account. Plain rows, not ``JournalLine``: a busy
    year has tens of thousands, and those would take seconds to load."""
    rows = session.execute(
        select(
            JournalLine.entry_id,
            JournalLine.id,
            JournalLine.account_id,
            Account.code.label("account_code"),
            Account.name.label("account_name"),
            Account.tax_rate,
            JournalLine.debit_cents,
            JournalLine.credit_cents,
            JournalLine.description,
            JournalLine.card_id,
            JournalLine.contact_id,
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(*entries)
        .order_by(JournalLine.id)
    )
    lines = defaultdict(list)
    for row in rows:
        lines[row.entry_id].append(row)
    return lines


def daily_balances(session: Session, account_id: int, date_from: date, date_to: date) -> list[tuple[date, int]]:
    """The account's balance at the end of each day, for the line on its Bank accounts card."""
    _check_dates(date_from, date_to)
    if session.get(Account, account_id) is None:
        raise NotFound(
            "This account isn't in the chart of accounts any more. Nothing was changed. Load this page again."
        )
    changes = session.execute(
        select(JournalEntry.entry_date, func.sum(JournalLine.debit_cents - JournalLine.credit_cents))
        .join(JournalLine)
        .where(JournalLine.account_id == account_id, *_booked_between(date_from, date_to))
        .group_by(JournalEntry.entry_date)
    )
    change_by_day = {day: int(cents) for day, cents in changes}
    balance = net_by_account(session, None, date_from - timedelta(days=1)).get(account_id, 0)
    balances = []
    for offset in range((date_to - date_from).days + 1):
        day = date_from + timedelta(days=offset)
        balance += change_by_day.get(day, 0)
        balances.append((day, balance))
    return balances


def _booked_between(date_from: date, date_to: date) -> tuple[ColumnElement[bool], ...]:
    return JournalEntry.status.in_(BOOKED_STATUSES), JournalEntry.entry_date.between(date_from, date_to)


def usernames(session: Session) -> dict[int | None, str]:
    return {user.id: user.username for user in session.scalars(select(User))}


def _label(account: Account) -> str:
    return f"{account.code} {account.name}" if account.code else account.name


def _check_dates(date_from: date, date_to: date) -> None:
    if date_from > date_to:
        raise BookkeepingError("The start date is after the end date.")
