"""Moving off Xero and the Google Sheet (flowchart B10 D).

* Xero history: every journal from Xero's Journal Report is copied as a read-only entry (status Locked, source
  xero_history), so reports and month-end in the app start from the same books as Xero.
* Cards: every row of the inventory sheet becomes a card with a CL- serial and its cost. No entries are made:
  the cost is already in 1290 through the Xero history. The result shows 1290 against the unsold card cost.

Both are all or nothing, and both refuse to run twice.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import ImportRefused
from ..imports import inventory_sheet, xero_journals
from ..models import Account, AccountKind, Card, CardStatus, EntrySource, EntryStatus, JournalEntry, JournalLine, User
from . import accounts as acct
from . import ledger, reports

XERO_REFERENCE = "Xero journal {id}: {title}"
XERO_REFERENCE_PREFIX = "Xero journal "
UNSOLD_STATUSES = (CardStatus.HOLD, CardStatus.LISTED, CardStatus.AT_GRADER)


# Accounts Xero has since deleted still appear in old journals. They are added as inactive accounts, with the kind
# their code range has in Xero's standard chart, so the history and its reports stay complete.
KIND_BY_FIRST_DIGIT = {
    "1": AccountKind.ASSET,
    "2": AccountKind.LIABILITY,
    "3": AccountKind.CAPITAL,
    "4": AccountKind.INCOME,
    "5": AccountKind.COST,
    "6": AccountKind.EXPENSE,
    "7": AccountKind.INCOME,
    "8": AccountKind.EXPENSE,
    "9": AccountKind.ASSET,
}


@dataclass(frozen=True)
class XeroImportResult:
    journals: int
    lines: int
    added_accounts: list[str]
    first_date: date | None = None
    last_date: date | None = None


@dataclass(frozen=True)
class CardImportResult:
    cards: int
    unsold_cost_cents: int
    inventory_account_cents: int

    @property
    def difference_cents(self) -> int:
        return self.inventory_account_cents - self.unsold_cost_cents


def import_xero_journals(
    session: Session, user: User | None, rows: list[list[object]], covering: tuple[date, date] | None = None
) -> XeroImportResult:
    """Bring the Journal Report in as locked history. ``covering`` is the date range Jesse said the file covers
    (Imports and exports); a journal outside it means the wrong file, so nothing is imported."""
    ledger.require_approver(user, "import Xero history")
    if not session.scalar(select(func.count()).select_from(Account)):
        # Every account would otherwise come in as "deleted in Xero", and uncoded bank lines would not match.
        raise ImportRefused(
            "The chart of accounts is empty. Import your chart from Xero or use the recommended chart first "
            "(Accounting › Imports and exports), then import the Journal Report."
        )
    journals = xero_journals.parse(rows)
    dates = sorted(journal.journal_date for journal in journals if journal.journal_date)
    if covering and dates and (dates[0] < covering[0] or dates[-1] > covering[1]):
        raise ImportRefused(
            f"The file has journals from {dates[0]:%b %d, %Y} to {dates[-1]:%b %d, %Y}, outside the dates you gave "
            f"({covering[0]:%b %d, %Y} to {covering[1]:%b %d, %Y}). Nothing was imported."
        )
    _refuse_already_imported(session, [journal.journal_id for journal in journals])
    unbalanced = [
        str(journal.journal_id)
        for journal in journals
        if sum(line.debit_cents for line in journal.lines) != sum(line.credit_cents for line in journal.lines)
    ]
    if unbalanced:
        raise ImportRefused(f"Journals {', '.join(unbalanced[:10])} do not balance. Nothing was imported.")
    accounts = _account_lookup(session)
    added_accounts = _add_deleted_xero_accounts(session, accounts, journals)
    line_count = 0
    for journal in sorted(journals, key=lambda j: j.journal_id):
        entry = JournalEntry(
            entry_date=journal.journal_date,
            reference=XERO_REFERENCE.format(id=journal.journal_id, title=journal.title or "journal"),
            source=EntrySource.XERO_HISTORY,
            status=EntryStatus.LOCKED,
            created_by_id=user.id,
            posted_by_id=user.id,
            lines=[
                JournalLine(
                    account_id=_find(accounts, line).id,
                    debit_cents=line.debit_cents,
                    credit_cents=line.credit_cents,
                    description=journal.title,
                )
                for line in journal.lines
                if line.debit_cents or line.credit_cents
            ],
        )
        session.add(entry)
        line_count += len(entry.lines)
    session.flush()
    audit.log(session, user, "xero.import", "journal_entry", "", f"{len(journals)} journals, {line_count} lines")
    return XeroImportResult(
        journals=len(journals),
        lines=line_count,
        added_accounts=added_accounts,
        first_date=dates[0] if dates else None,
        last_date=dates[-1] if dates else None,
    )


def import_inventory_sheet(session: Session, user: User | None, rows: list[list[object]]) -> CardImportResult:
    ledger.require_approver(user, "import the inventory sheet")
    if session.scalar(select(func.count(Card.id))):
        raise ImportRefused("Cards already exist. The sheet is only imported once, into an empty inventory.")
    sheet_cards = inventory_sheet.parse(rows)
    for number, sheet_card in enumerate(sheet_cards, start=1):
        session.add(
            Card(
                serial=f"CL-{number:06d}",
                description=sheet_card.description,
                lot=sheet_card.lot,
                purchase_date=sheet_card.purchase_date,
                listed_date=sheet_card.listed_date,
                cost_cents=sheet_card.cost_cents,
                status=_status(sheet_card),
            )
        )
    session.flush()
    unsold = session.scalar(select(func.coalesce(func.sum(Card.cost_cents), 0)).where(Card.status.in_(UNSOLD_STATUSES)))
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    in_books = session.scalar(
        select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0))
        .join(JournalEntry)
        .where(JournalLine.account_id == inventory_id, JournalEntry.status.in_(reports.BOOKED_STATUSES))
    )
    audit.log(session, user, "cards.import", "card", "", f"{len(sheet_cards)} cards from the inventory sheet")
    return CardImportResult(
        cards=len(sheet_cards), unsold_cost_cents=int(unsold), inventory_account_cents=int(in_books)
    )


def _status(card: inventory_sheet.SheetCard) -> CardStatus:
    """The sheet's rules (main file, page 2): sold at $0 means lost; a listed date means Listed; else Hold."""
    if card.sold:
        return CardStatus.LOST if card.sold_price_cents == 0 else CardStatus.SOLD
    return CardStatus.LISTED if card.listed else CardStatus.HOLD


def _refuse_already_imported(session: Session, journal_ids: list[int]) -> None:
    existing = set(
        session.scalars(select(JournalEntry.reference).where(JournalEntry.source == EntrySource.XERO_HISTORY))
    )
    imported_ids = {reference.removeprefix(XERO_REFERENCE_PREFIX).split(":")[0] for reference in existing}
    repeats = sorted({str(i) for i in journal_ids} & imported_ids, key=int)
    if repeats:
        raise ImportRefused(f"Xero journals {', '.join(repeats[:10])} are already imported. Nothing was imported.")


def _account_lookup(session: Session) -> dict[str, Account]:
    lookup = {}
    for account in session.scalars(select(Account)):
        lookup[f"name:{account.name}"] = account
        if account.code:
            lookup[f"code:{account.code}"] = account
    return lookup


def _add_deleted_xero_accounts(
    session: Session, accounts: dict[str, Account], journals: list[xero_journals.XeroJournal]
) -> list[str]:
    added = []
    for journal in journals:
        for line in journal.lines:
            if _find(accounts, line) is not None:
                continue
            kind = KIND_BY_FIRST_DIGIT.get((line.account_code or "")[:1])
            if kind is None:
                raise ImportRefused(
                    f"Journal {journal.journal_id}: account '{line.account_name}' has no code and is not in the chart. "
                    "Nothing was imported."
                )
            account = Account(
                code=line.account_code,
                name=_free_name(accounts, line.account_name),
                kind=kind,
                xero_type="Deleted in Xero",
                active=False,
            )
            session.add(account)
            session.flush()
            accounts[f"code:{account.code}"] = accounts[f"name:{account.name}"] = account
            added.append(f"{account.code} {account.name}")
    return added


def _free_name(accounts: dict[str, Account], name: str) -> str:
    """Account names are unique; a deleted account may share its name with a current one."""
    return name if f"name:{name}" not in accounts else f"{name} (deleted in Xero)"


def _find(accounts: dict[str, Account], line: xero_journals.XeroLine) -> Account | None:
    if line.account_code:
        return accounts.get(f"code:{line.account_code}")
    return accounts.get(f"name:{line.account_name}")
