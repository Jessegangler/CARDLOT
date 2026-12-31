"""Moving off Xero and the Google Sheet (flowchart B10 D).

* Xero history: every journal from Xero's Journal Report is copied as a read-only entry (status Locked, source
  xero_history), so reports and month-end in the app start from the same books as Xero.
* Cards: every row of the inventory sheet becomes a card with a CL- serial and its cost. No entries are made:
  the cost comes into 1290 through the Xero history.

The two do not need each other and can come in either order. Whichever comes second shows 1290 against the unsold
card cost.

Both are all or nothing. The Xero history refuses to run twice. The inventory sheet again only fills in what is blank
on its cards: their sale history, dates, prices, notes, and the details their title gives (imports/card_title.py).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import ImportRefused
from ..imports import inventory_sheet, xero_journals
from ..imports.card_title import read_card_title
from ..models import (
    Account,
    AccountKind,
    Card,
    CardStatus,
    Channel,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    User,
)
from ..permissions import Permission, require
from . import accounts as acct
from . import business, ledger, low_value_cards, reports
from .card_names import use_one_spelling
from .cards import next_serial, sold_in_app

XERO_REFERENCE = "Xero journal {id}: {title}"
XERO_REFERENCE_PREFIX = "Xero journal "


# An account Xero has since deleted still appears in old journals, but the Journal Report doesn't say what kind it was.
# It gets the kind of the accounts around its code, when at least this many are there and all agree.
NEIGHBOURS_TO_JUDGE_BY = 2


@dataclass(frozen=True)
class XeroImportResult:
    journals: int
    lines: int
    added_accounts: list[str]
    first_date: date | None = None
    last_date: date | None = None
    inventory: InventoryComparison | None = None  # None while there are no cards to compare with


@dataclass(frozen=True)
class InventoryComparison:
    """The cost of the unsold cards, the low-value ones included, and 1290 in the books."""

    unsold_cost_cents: int
    inventory_account_cents: int

    @property
    def difference_cents(self) -> int:
        return self.inventory_account_cents - self.unsold_cost_cents


@dataclass(frozen=True)
class CardImportResult:
    cards: int
    unsold_cost_cents: int
    books: InventoryComparison | None  # None while the books have nothing booked to compare with
    updated: int | None = None  # set when the cards were already there and only their details were filled in
    not_matched: int = 0


def import_xero_journals(
    session: Session, user: User | None, rows: list[list[object]], covering: tuple[date, date] | None = None
) -> XeroImportResult:
    """Bring the Journal Report in as locked history. ``covering`` is the date range Jesse said the file covers
    (Imports and exports); a journal outside it means the wrong file, so nothing is imported."""
    require(user, "import Xero history", Permission.SET_UP_BOOKS)
    if not session.scalar(select(func.count()).select_from(Account)):
        # Every account would otherwise come in as "deleted in Xero", and uncoded bank lines would not match.
        raise ImportRefused(
            "The chart of accounts is empty. Import your chart from Xero or use the recommended chart first "
            "(Accounting › Imports and exports), then import the Journal Report. Nothing was imported."
        )
    if ledger.starting_entry(session) is not None:
        raise ImportRefused(
            "The books already have their starting balances, and the history would count that money twice. Undo the "
            "starting balances first. Nothing was imported."
        )
    if session.scalar(select(JournalEntry.id).where(JournalEntry.source == EntrySource.QUICKBOOKS_HISTORY).limit(1)):
        raise ImportRefused("The books already have their history from QuickBooks. Nothing was imported.")
    journals = read_journal_report(rows, covering, "Nothing was imported.")
    dates = sorted(journal.journal_date for journal in journals if journal.journal_date)
    _refuse_already_imported(session, [journal.journal_id for journal in journals])
    accounts = account_lookup(session)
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
                    account_id=find_account(accounts, line).id,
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
        inventory=compare_inventory(session),
    )


def read_journal_report(
    rows: list[list[object]], covering: tuple[date, date] | None, nothing_changed: str
) -> list[xero_journals.XeroJournal]:
    """The file's journals, once they balance and fit the dates given. ``nothing_changed`` ends each refusal."""
    journals = xero_journals.parse(rows)
    dates = sorted(journal.journal_date for journal in journals if journal.journal_date)
    if covering and dates and (dates[0] < covering[0] or dates[-1] > covering[1]):
        raise ImportRefused(
            f"The file has journals from {dates[0]:%b %d, %Y} to {dates[-1]:%b %d, %Y}, outside the dates you gave "
            f"({covering[0]:%b %d, %Y} to {covering[1]:%b %d, %Y}). {nothing_changed}"
        )
    unbalanced = [
        str(journal.journal_id)
        for journal in journals
        if sum(line.debit_cents for line in journal.lines) != sum(line.credit_cents for line in journal.lines)
    ]
    if unbalanced:
        raise ImportRefused(f"Journals {', '.join(unbalanced[:10])} do not balance. {nothing_changed}")
    return journals


def import_inventory_sheet(session: Session, user: User | None, rows: list[list[object]]) -> CardImportResult:
    require(user, "import the inventory sheet", Permission.IMPORT_CARDS)
    sheet_cards = inventory_sheet.parse(rows)
    if session.scalar(select(func.count(Card.id)).where(Card.id.not_in(sold_in_app()))):
        return _fill_in_from_sheet(session, user, sheet_cards)
    sold = {card.serial: card for card in session.scalars(select(Card))}
    added = 0
    prefix = business.serial_prefix(session)
    for number, sheet_card in enumerate(sheet_cards, start=1):
        serial = _sheet_serial(prefix, number)
        if serial in sold:
            if sold[serial].description == sheet_card.description:
                continue  # this card is here already, sold in the app
            serial = max(next_serial(session), _sheet_serial(prefix, len(sheet_cards) + 1))
        added += 1
        session.add(
            Card(
                serial=serial,
                description=sheet_card.description,
                cost_cents=sheet_card.cost_cents,
                status=_status(sheet_card),
                **_details(sheet_card),
                **_sale_history(sheet_card),
            )
        )
    use_one_spelling(session, user)
    audit.log(session, user, "cards.import", "card", "", f"{added} cards from the inventory sheet")
    return _import_result(session, added)


def _fill_in_from_sheet(session: Session, user: User, sheet_cards: list[inventory_sheet.SheetCard]) -> CardImportResult:
    """The sheet again, once its cards are in: fill in what is still blank on them.

    No card is added and no cost changes. A card is the same one when its row still gives its serial and title.
    """
    cards = {card.serial: card for card in session.scalars(select(Card))}
    matched = updated = 0
    prefix = business.serial_prefix(session)
    for number, sheet_card in enumerate(sheet_cards, start=1):
        card = cards.get(_sheet_serial(prefix, number))
        if card is None or card.description != sheet_card.description:
            continue
        matched += 1
        updated += _fill_in_card(card, sheet_card)
    if not updated:
        raise ImportRefused(
            f"Cards already exist, and this sheet has nothing to fill in on them ({matched} of its "
            f"{len(sheet_cards)} rows match a card). Nothing was imported."
        )
    use_one_spelling(session, user)
    audit.log(session, user, "cards.fill_in", "card", "", f"{updated} cards filled in from the inventory sheet")
    return _import_result(session, matched, updated=updated, not_matched=len(sheet_cards) - matched)


def _fill_in_card(card: Card, sheet_card: inventory_sheet.SheetCard) -> bool:
    """Only blanks are filled. Tick boxes are left alone: an unticked one may have been unticked by a person. The
    sale is only for a card that came in as sold from this sheet: one sold in the app has a channel, and its sale is
    already recorded."""
    changed = False
    for field, value in _details(sheet_card).items():
        if isinstance(value, bool):
            continue
        if _is_blank(getattr(card, field)) and not _is_blank(value):
            setattr(card, field, value)
            changed = True
    came_in_sold = card.status == CardStatus.SOLD and card.sold_channel is None and card.sheet_sold_date is None
    if came_in_sold and sheet_card.sold:
        card.status = _status(sheet_card)
        for field, value in _sale_history(sheet_card).items():
            setattr(card, field, value)
        changed = True
    return changed


def _is_blank(value: object) -> bool:
    """A price of 0 is not blank."""
    return value is None or value == ""


def _details(sheet_card: inventory_sheet.SheetCard) -> dict[str, object]:
    """The ``Card`` columns the row gives: its own columns, and what its title says."""
    return {
        "lot": sheet_card.lot,
        "purchase_date": sheet_card.purchase_date,
        "purchase_fees_cents": sheet_card.purchase_fees_cents,
        "listed_date": sheet_card.listed_date,
        "listed_price_cents": sheet_card.listed_price_cents,
        "notes": sheet_card.note[: Card.notes.type.length],
        **asdict(read_card_title(sheet_card.description)),
    }


def _sheet_serial(prefix: str, number: int) -> str:
    return f"{prefix}{number:06d}"


def _sale_history(card: inventory_sheet.SheetCard) -> dict[str, object]:
    """The sheet does not say where a card sold, so only a trade gets a channel."""
    if _status(card) != CardStatus.SOLD:
        return {}
    return {
        "sheet_sold_date": card.sold_date,
        "sheet_sold_price_cents": card.sold_price_cents,
        "sheet_sold_net_cents": card.sold_net_cents,
        "sold_channel": Channel.TRADE if card.traded else None,
    }


def _import_result(session: Session, cards: int, **filled_in: int) -> CardImportResult:
    unsold = low_value_cards.unsold_cost_cents(session)
    return CardImportResult(cards=cards, unsold_cost_cents=unsold, books=compare_inventory(session), **filled_in)


def compare_inventory(session: Session) -> InventoryComparison | None:
    """The cards against 1290 in the books, or None until both are in: before that, a difference means nothing."""
    inventory_id = acct.find_account_id(session, acct.CARD_INVENTORY)
    has_cards = session.scalar(select(Card.id).limit(1)) is not None
    if inventory_id is None or not has_cards or not _has_booked_entries(session):
        return None
    in_books = session.scalar(
        select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0))
        .join(JournalEntry)
        .where(JournalLine.account_id == inventory_id, JournalEntry.status.in_(reports.BOOKED_STATUSES))
    )
    return InventoryComparison(
        unsold_cost_cents=low_value_cards.unsold_cost_cents(session), inventory_account_cents=int(in_books)
    )


def _has_booked_entries(session: Session) -> bool:
    booked = select(JournalEntry.id).where(JournalEntry.status.in_(reports.BOOKED_STATUSES))
    return session.scalar(booked.limit(1)) is not None


def _status(card: inventory_sheet.SheetCard) -> CardStatus:
    """The sheet's rules (main file, page 2): sold at $0 or noted lost means lost; a listed date means Listed; else
    Hold."""
    if card.sold:
        return CardStatus.LOST if card.lost else CardStatus.SOLD
    return CardStatus.LISTED if card.listed else CardStatus.HOLD


def _refuse_already_imported(session: Session, journal_ids: list[int]) -> None:
    existing = set(
        session.scalars(select(JournalEntry.reference).where(JournalEntry.source == EntrySource.XERO_HISTORY))
    )
    imported_ids = {reference.removeprefix(XERO_REFERENCE_PREFIX).split(":")[0] for reference in existing}
    repeats = sorted({str(i) for i in journal_ids} & imported_ids, key=int)
    if repeats:
        raise ImportRefused(f"Xero journals {', '.join(repeats[:10])} are already imported. Nothing was imported.")


def account_lookup(session: Session) -> dict[str, Account]:
    """The chart by code and by name, for ``find_account``."""
    lookup = {}
    for account in session.scalars(select(Account)):
        lookup[f"name:{account.name}"] = account
        if account.code:
            lookup[f"code:{account.code}"] = account
    if own_bank := acct.chosen_bank(session):  # our own history has our bank account by its old name
        lookup.setdefault(f"name:{acct.BUSINESS_BANK}", own_bank)
    return lookup


def _add_deleted_xero_accounts(
    session: Session, accounts: dict[str, Account], journals: list[xero_journals.XeroJournal]
) -> list[str]:
    """Deleted accounts come in as inactive ones, so the history and its reports stay complete."""
    added = []
    chart = list(accounts.values())
    unknown: dict[str, str] = {}
    for journal in journals:
        for line in journal.lines:
            if find_account(accounts, line) is not None:
                continue
            if not line.account_code:
                raise ImportRefused(
                    f"Journal {journal.journal_id}: account '{line.account_name}' has no code and is not in the chart. "
                    "Nothing was imported."
                )
            kind = _kind_of_neighbours(chart, line.account_code)
            if kind is None:
                unknown[line.account_code] = line.account_name
                continue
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
    if unknown:
        # A wrong guess would move money between the profit and the balance sheet without anyone seeing it.
        names = ", ".join(f"{code} {name}" for code, name in sorted(unknown.items()))
        raise ImportRefused(
            f"These accounts are in the Journal Report but not in your chart, probably because they were deleted in "
            f"Xero: {names}. CARDLOT can't tell what kind they were. Add each with its code and type in Accounting › "
            "Chart of accounts, then import the file again. Nothing was imported."
        )
    return added


def _kind_of_neighbours(chart: list[Account], code: str) -> AccountKind | None:
    """The kind every account of the chart has whose code is as long and starts with the same digit, or None when
    they differ or are too few."""
    kinds = {
        account.id: account.kind
        for account in chart
        if account.code and len(account.code) == len(code) and account.code[0] == code[0]
    }
    agree = len(kinds) >= NEIGHBOURS_TO_JUDGE_BY and len(set(kinds.values())) == 1
    return next(iter(kinds.values())) if agree else None


def _free_name(accounts: dict[str, Account], name: str) -> str:
    """Account names are unique; a deleted account may share its name with a current one."""
    return name if f"name:{name}" not in accounts else f"{name} (deleted in Xero)"


def find_account(accounts: dict[str, Account], line: xero_journals.XeroLine) -> Account | None:
    """The account a Journal Report line belongs to: by code, or by name when it has none (bank accounts)."""
    if line.account_code:
        return accounts.get(f"code:{line.account_code}")
    return accounts.get(f"name:{line.account_name}")
