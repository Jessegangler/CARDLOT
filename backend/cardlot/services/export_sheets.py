"""The spreadsheets of "Download everything" (#446): which columns each has, and how a cell is written.

Every column is named here, never a whole table, so a new column in the database can't slip out by itself. Rows are
read and written a few at a time, so a big inventory never sits in memory. The headings of the cards are ones the
importer knows (data/inventory_columns.csv), so the file comes back in with the same cards and costs (#433).
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from datetime import date
from itertools import chain, islice
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, aliased, joinedload

from ..imports.any_sheet.fields import WORDS_WE_HAVE_NO_FIELD_FOR, plain_heading
from ..imports.any_sheet.values import is_blank
from ..models import (
    Account,
    Card,
    CardKind,
    CardStatus,
    Channel,
    Consignment,
    Contact,
    EntryStatus,
    JournalEntry,
    JournalLine,
    LowValueMove,
    MileageLeg,
    Owner,
    OwnerHours,
    PayRun,
    Sale,
    SaleItem,
    SalePileItem,
    WhatnotShow,
    WhatnotShowCard,
    Worker,
    WorkerDebt,
    WorkerPayment,
    as_utc,
)
from ..us_time import local
from . import business, selling_places, worker_debts
from .accounts import payment_accounts
from .completed_sales import CompletedSale, completed_sales
from .named_piles import every_pile
from .reports import BOOKED_STATUSES

ROWS_AT_A_TIME = 1000
ROWS_PER_SHEET = 1_000_000  # Excel shows 1,048,576 at most
COLUMN_WIDTH = 18
MONEY_FORMAT = "#,##0.00"
FIRST_EXCEL_YEAR = 1900  # Excel has no dates before it, and a mistyped year can be 1026
# Excel, or a CSV saved from it, could take text that starts like this for a formula.
FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")
# Has a word that the importer never takes for a field, so their own "Shipping" can't change what a card cost.
EXTRA_PREFIX = "Extra value: "

# The importer reads these words back as the same status and place (imports/any_sheet/statuses.py).
STATUS_WORDS = {
    CardStatus.HOLD: "On hold",
    CardStatus.LISTED: "Listed",
    CardStatus.AT_GRADER: "At grader",
    CardStatus.WITH_SELLER: "On consignment",
    CardStatus.SOLD: "Sold",
    CardStatus.LOST: "Lost",
    CardStatus.GIVEN_AWAY: "Given away",
    CardStatus.OPENED: "Opened",
}
KIND_WORDS = {
    CardKind.SPORTS: "Sports card",
    CardKind.GAME: "Trading card game",
    CardKind.SEALED_BOX: "Sealed box",
    CardKind.SEALED_PACK: "Sealed pack",
    CardKind.OTHER: "Other card",
}
CHANNEL_WORDS = {
    Channel.EBAY: "eBay",
    Channel.WHATNOT: "Whatnot",
    Channel.DIRECT: "Direct",
    Channel.IN_PERSON: "In person",
    Channel.TRADE: "Trade",
    Channel.CONSIGNMENT: "Consignment",
}


@dataclass(frozen=True)
class Column:
    """``value`` takes the row as the query gives it. An ``is_money`` column holds whole cents."""

    title: str
    value: Callable[[Any], object]
    is_money: bool = False


@dataclass(frozen=True)
class Sheet:
    name: str
    columns: list[Column]
    rows: Iterable[Any]


def write_book(path: Path, sheets: Iterable[Sheet]) -> dict[str, int]:
    """Save the sheets as one Excel file. Returns how many rows each has. One too long for Excel goes on in the next."""
    book = Workbook(write_only=True)
    counts = {}
    for sheet in sheets:
        rows, count, part = iter(sheet.rows), 0, 1
        while part == 1 or (first := next(rows, None)) is not None:
            some = islice(rows, ROWS_PER_SHEET) if part == 1 else chain([first], islice(rows, ROWS_PER_SHEET - 1))
            count += _write_page(book, sheet.name if part == 1 else f"{sheet.name} {part}", sheet.columns, some)
            part += 1
        counts[sheet.name] = count
    book.save(path)
    return counts


def _write_page(book: Workbook, name: str, columns: list[Column], rows: Iterable[Any]) -> int:
    page = book.create_sheet(name)
    page.freeze_panes = "A2"
    for index in range(1, len(columns) + 1):
        page.column_dimensions[get_column_letter(index)].width = COLUMN_WIDTH
    headings = [_cell(page, column.title) for column in columns]
    for heading in headings:
        heading.font = Font(bold=True)
    page.append(headings)
    count = 0
    for row in rows:
        page.append([_cell(page, column.value(row), column.is_money) for column in columns])
        count += 1
    return count


def _cell(page: Any, value: object, is_money: bool = False) -> WriteOnlyCell | None:
    if value is None or value == "":
        return None
    if is_money:
        cell = WriteOnlyCell(page, int(value) / 100)
        cell.number_format = MONEY_FORMAT
        return cell
    if isinstance(value, bool):
        value = "Yes" if value else "No"
    if isinstance(value, date) and value.year < FIRST_EXCEL_YEAR:
        value = value.isoformat()
    if not isinstance(value, str):
        return WriteOnlyCell(page, value)
    cell = WriteOnlyCell(page, ILLEGAL_CHARACTERS_RE.sub("", value))
    cell.data_type = "s"  # text stays text, also "=1+1" and "#N/A"
    if value.startswith(FORMULA_STARTS):
        cell.quotePrefix = True  # and it still is when somebody edits the cell
    return cell


def _stream(session: Session, query: Select) -> Iterator[Any]:
    return iter(session.execute(query.execution_options(yield_per=ROWS_AT_A_TIME)))


# Cards


def own_cards(session: Session) -> list[Sheet]:
    """Only our own: someone else's would come back in as ours, at no cost."""
    sales = {sale.card_id: sale for sale in completed_sales(session, date.min, date.max)}

    def sold(pick: Callable[[CompletedSale], object]) -> Callable[[Card], object]:
        # A card that came back is here again: with its old sale the importer would count it as sold.
        return lambda card: pick(sales[card.id]) if card.status == CardStatus.SOLD and card.id in sales else None

    sold_where = CHANNEL_WORDS | selling_places.names(session)
    columns = [
        *_card_columns(),
        *_kind_columns(session),
        Column("Price paid", lambda card: card.cost_cents, is_money=True),
        Column("Fees paid", lambda card: card.purchase_fees_cents, is_money=True),
        Column("Date sold", sold(lambda sale: sale.sold_date)),
        Column("Sold price", sold(lambda sale: sale.price_cents), is_money=True),
        Column("Net after fees", sold(lambda sale: sale.net_cents if sale.fees_known else None), is_money=True),
        Column("Sold where", sold(lambda sale: sold_where.get(sale.channel, ""))),
        Column("Who has it", lambda card: card.consignment.contact.name if card.consignment else ""),
        *_extra_columns(session),
    ]
    return [Sheet("Cards", columns, _cards(session, someone_elses=False))]


def cards_of_others(session: Session) -> list[Sheet]:
    columns = [
        Column("Owner", lambda card: card.consignment.contact.name),
        Column("Taken in on", lambda card: card.consignment.start_date),
        *_card_columns(),
        *_kind_columns(session),
        *_extra_columns(session),
    ]
    return [Sheet("Cards of others", columns, _cards(session, someone_elses=True))]


def _cards(session: Session, someone_elses: bool) -> Iterator[Card]:
    query = (
        select(Card)
        .where(Card.is_someone_elses if someone_elses else ~Card.is_someone_elses)
        .options(joinedload(Card.consignment).joinedload(Consignment.contact))
        .order_by(Card.id)
    )
    return (row.Card for row in _stream(session, query))


def _kind_columns(session: Session) -> list[Column]:
    """Only when there is something else than sports cards (#436)."""
    if session.scalar(select(Card.id).where(Card.kind != CardKind.SPORTS).limit(1)) is None:
        return []
    return [
        Column("Kind", lambda card: KIND_WORDS[CardKind(card.kind)]),
        Column("Language", lambda card: card.language),
    ]


def _card_columns() -> list[Column]:
    return [
        Column("Inventory number", lambda card: card.serial),
        Column("Card title", _title),
        Column("Status", lambda card: STATUS_WORDS[card.status]),
        Column("Quantity", lambda card: card.group_count),
        Column("Date bought", lambda card: card.purchase_date),
        Column("Lot", lambda card: card.lot),
        Column("Location", lambda card: card.location),
        Column("Player", lambda card: card.player),
        Column("Year", lambda card: card.year),
        Column("Brand", lambda card: card.manufacturer),
        Column("Set", lambda card: card.set_name),
        Column("Card number", lambda card: card.card_number),
        Column("Insert", lambda card: card.insert_name),
        Column("Parallel", lambda card: card.variation),
        Column("Sport", lambda card: card.sport),
        Column("Team", lambda card: card.team),
        # A yes or no beside the detail itself says nothing more, and the importer refuses a card where they disagree.
        Column("Is numbered", lambda card: "" if card.print_run else card.numbered_answer),
        Column("Print run", lambda card: card.print_run),
        Column("Is graded", lambda card: "" if _has_grade(card) else card.graded_answer),
        Column("Grader", lambda card: card.grader),
        Column("Grade", lambda card: card.grade),
        Column("Certificate number", lambda card: card.cert_number),
        Column("Condition", lambda card: card.condition),
        Column("Rookie", lambda card: card.is_rookie or None),
        Column("Autograph", lambda card: card.is_autographed or None),
        Column("Relic", lambda card: card.is_relic or None),
        Column("Color match", lambda card: card.is_color_match or None),
        Column("Number match", lambda card: card.is_number_match or None),
        Column("Date listed", lambda card: card.listed_date),
        Column("Listed price", lambda card: card.listed_price_cents, is_money=True),
        Column("Lowest price", lambda card: card.lowest_price_cents, is_money=True),
        Column("eBay item number", lambda card: card.ebay_item_id),
        Column("Comp price", lambda card: card.seen_sold_price_cents, is_money=True),
        Column("Comp seen on", lambda card: card.seen_sold_on),
        Column("Times shown", lambda card: card.times_shown or None),
        Column("Assigned to", lambda card: card.assigned_to),
        Column("Notes", lambda card: card.notes),
    ]


def _title(card: Card) -> str:
    """The importer leaves out a row without a title, and then the card would be missing."""
    return next((text for text in (card.description, card.player) if not is_blank(text)), f"Card {card.serial}")


def _has_grade(card: Card) -> bool:
    return bool(card.grader or card.grade or card.cert_number)


def _extra_columns(session: Session) -> list[Column]:
    """One for each heading that people's own spreadsheets had and CARDLOT has no place for."""
    headings: dict[str, None] = {}  # in the order they came
    for (extras,) in _stream(session, select(Card.extra_fields).where(Card.extra_fields.is_not(None))):
        headings.update(dict.fromkeys(extras))
    return [
        Column(_extra_title(heading), lambda card, heading=heading: (card.extra_fields or {}).get(heading))
        for heading in headings
    ]


def _extra_title(heading: str) -> str:
    is_safe = WORDS_WE_HAVE_NO_FIELD_FOR & set(plain_heading(heading).split())
    return heading if is_safe else EXTRA_PREFIX + heading


# Empty for the low-value cards that are in no pile with a name.
PILE = "Pile"


def _pile_names(session: Session) -> dict[int | None, str]:
    return {pile.id: pile.name for pile in every_pile(session)}


def low_value_cards(session: Session) -> list[Sheet]:
    """The cards kept by count: what is in each pile is the sum of its rows."""
    piles = _pile_names(session)
    columns = [
        Column("Date", lambda move: move.move_date),
        Column(PILE, lambda move: piles.get(move.pile_id, "")),
        Column("What happened", lambda move: move.kind.value.capitalize()),
        Column("Cards in or out", lambda move: move.cards),
        Column("Cost in or out", lambda move: move.cost_cents, is_money=True),
        Column("Lot", lambda move: move.lot),
        Column("Note", lambda move: move.note),
        Column("Entry", lambda move: move.entry_id),
    ]
    rows = _stream(session, select(*_of(LowValueMove, "move_date pile_id kind cards cost_cents lot note entry_id id")))
    return [Sheet("Low-value cards", columns, rows)]


# Sales, people and drives


def sales(session: Session) -> list[Sheet]:
    zone = business.clock(session)
    account_names = {each.payment: each.name for each in payment_accounts(session)}
    sales_query = (
        select(Sale, Contact.name.label("buyer"), JournalEntry.reference)
        .outerjoin(Contact, Contact.id == Sale.buyer_contact_id)
        .outerjoin(JournalEntry, JournalEntry.id == Sale.entry_id)
        .order_by(Sale.sale_date, Sale.id)
    )
    sold_where = CHANNEL_WORDS | selling_places.names(session)
    sale_columns = [
        Column("Sale", lambda row: row.Sale.id),
        Column("Date", lambda row: row.Sale.sale_date),
        Column("Sold where", lambda row: sold_where.get(row.Sale.channel, "")),
        Column("Reference", lambda row: row.reference),
        Column("Order number", lambda row: row.Sale.order_number),
        Column("Buyer", lambda row: row.buyer),
        Column("Buyer's state", lambda row: row.Sale.buyer_state),
        Column("Paid with", lambda row: account_names.get(row.Sale.payment_method) or _words(row.Sale.payment_method)),
        Column("Shipping charged", lambda row: row.Sale.shipping_cents, is_money=True),
        Column("Shipping refunded", lambda row: row.Sale.shipping_refunded_cents, is_money=True),
        Column("Sales tax", lambda row: row.Sale.tax_cents, is_money=True),
        Column("Payment fee", lambda row: row.Sale.fee_cents, is_money=True),
        Column(
            "Shipped on", lambda row: local(zone, as_utc(row.Sale.shipped_at)).date() if row.Sale.shipped_at else None
        ),
        Column("Notes", lambda row: row.Sale.notes),
        Column("Entry", lambda row: row.Sale.entry_id),
    ]
    cards_query = (
        select(SaleItem, Sale.sale_date, Card.serial, Card.description)
        .join(Sale, Sale.id == SaleItem.sale_id)
        .join(Card, Card.id == SaleItem.card_id)
        .order_by(Sale.sale_date, SaleItem.id)
    )
    card_columns = [
        Column("Sale", lambda row: row.SaleItem.sale_id),
        Column("Date", lambda row: row.sale_date),
        Column("Inventory number", lambda row: row.serial),
        Column("Card title", lambda row: row.description),
        Column("Price", lambda row: row.SaleItem.price_cents, is_money=True),
        Column("Refunded", lambda row: row.SaleItem.refunded_cents, is_money=True),
        Column("Cost", lambda row: row.SaleItem.cost_cents, is_money=True),
        Column("Net after fees", lambda row: row.SaleItem.net_after_fees_cents, is_money=True),
        Column("Of it for the card's owner", lambda row: row.SaleItem.owner_cents or None, is_money=True),
        Column("What became of it", lambda row: _words(row.SaleItem.outcome.value)),
    ]
    piles = _pile_names(session)
    pile_query = select(SalePileItem, Sale.sale_date).join(Sale, Sale.id == SalePileItem.sale_id)
    pile_columns = [
        Column("Sale", lambda row: row.SalePileItem.sale_id),
        Column("Date", lambda row: row.sale_date),
        Column(PILE, lambda row: piles.get(row.SalePileItem.pile_id, "")),
        Column("Description", lambda row: row.SalePileItem.description),
        Column("Cards", lambda row: row.SalePileItem.count),
        Column("Price for all", lambda row: row.SalePileItem.price_cents, is_money=True),
        Column("Refunded", lambda row: row.SalePileItem.refunded_cents, is_money=True),
        Column("Cost", lambda row: row.SalePileItem.cost_cents, is_money=True),
        Column("Of it for the cards' owner", lambda row: row.SalePileItem.owner_cents or None, is_money=True),
        Column("Cards returned", lambda row: row.SalePileItem.returned),
    ]
    whatnot_query = (
        select(WhatnotShowCard, WhatnotShow.name, WhatnotShow.show_date, Card.serial, Card.description)
        .join(WhatnotShow, WhatnotShow.id == WhatnotShowCard.show_id)
        .join(Card, Card.id == WhatnotShowCard.card_id)
        .order_by(WhatnotShow.show_date, WhatnotShowCard.show_id, WhatnotShowCard.position)
    )
    whatnot_columns = [
        Column("Show", lambda row: row.name),
        Column("Date", lambda row: row.show_date),
        Column("Inventory number", lambda row: row.serial),
        Column("Card title", lambda row: row.description),
        Column("Result", lambda row: _words(row.WhatnotShowCard.result.value) if row.WhatnotShowCard.result else ""),
        Column("Listed price", lambda row: row.WhatnotShowCard.listed_cents, is_money=True),
        Column("Sold price", lambda row: row.WhatnotShowCard.sold_cents, is_money=True),
    ]
    return [
        Sheet("Sales", sale_columns, _stream(session, sales_query)),
        Sheet("Cards sold", card_columns, _stream(session, cards_query)),
        Sheet("Low-value cards sold", pile_columns, _stream(session, pile_query.order_by(SalePileItem.id))),
        Sheet("Whatnot shows", whatnot_columns, _stream(session, whatnot_query)),
    ]


def contacts(session: Session) -> list[Sheet]:
    columns = [
        Column("Name", lambda contact: contact.name),
        Column("Kind", lambda contact: contact.kind.value.capitalize()),
        Column("State", lambda contact: contact.state),
        Column("Phone, email or handle", lambda contact: contact.reach),
        Column("Accepts a resale certificate", lambda contact: contact.accepts_resale_certificate),
    ]
    query = select(*_of(Contact, "name kind state reach accepts_resale_certificate id"))
    return [Sheet("Contacts", columns, _stream(session, query.order_by(Contact.name, Contact.id)))]


def workers(session: Session) -> list[Sheet]:
    columns = [
        Column("Name", lambda worker: worker.name),
        Column("Kind", lambda worker: worker.kind.value.capitalize()),
        Column("First day", lambda worker: worker.started_on),
        Column("Last day", lambda worker: worker.ended_on),
        Column("W-9 on file since", lambda worker: worker.w9_on),
        Column("Year paid before CARDLOT", lambda worker: worker.earlier_year),
        Column("Paid before CARDLOT", lambda worker: worker.earlier_cents, is_money=True),
        Column("Commission (%)", lambda worker: worker.commission_basis_points / 100),
    ]
    query = select(
        *_of(Worker, "name kind started_on ended_on w9_on earlier_year earlier_cents commission_basis_points id")
    )
    payment_columns = [
        Column("Name", lambda payment: payment.name),
        Column("What for", lambda payment: payment.what_for),
        Column("Reported by a card company, PayPal or Venmo", lambda payment: payment.reported_by_others),
        Column("Entry", lambda payment: payment.entry_id),
    ]
    debt_columns = [
        Column("Name", lambda debt: debt.name),
        Column("Entry", lambda debt: debt.entry_id),
    ]
    debts = select(Worker.name, *_of(WorkerDebt, "entry_id id")).join(Worker)
    run_columns = [
        Column("Gross pay", lambda run: run.gross_cents, is_money=True),
        Column("Held back", lambda run: run.held_back_cents, is_money=True),
        Column("Employer's taxes", lambda run: run.employer_tax_cents, is_money=True),
        Column("Entry", lambda run: run.entry_id),
        Column("Entry of the taxes", lambda run: run.taxes_entry_id),
    ]
    runs = select(*_of(PayRun, "gross_cents held_back_cents employer_tax_cents entry_id taxes_entry_id id"))
    payments = select(Worker.name, *_of(WorkerPayment, "what_for reported_by_others entry_id id")).join(Worker)
    return [
        Sheet("Workers", columns, _stream(session, query.order_by(Worker.name))),
        Sheet("Payments", payment_columns, _stream(session, payments.order_by(WorkerPayment.id))),
        Sheet("Owed and paid back", debt_columns, _stream(session, debts.order_by(WorkerDebt.id))),
        Sheet("Pay runs", run_columns, _stream(session, runs.order_by(PayRun.id))),
    ]


def mileage(session: Session) -> list[Sheet]:
    names = worker_debts.names(session)
    columns = [
        Column("Date", lambda leg: leg.trip_date),
        Column("Driver", lambda leg: names.get(leg.driver, leg.driver)),
        Column("From", lambda leg: leg.from_place),
        Column("To", lambda leg: leg.to_place),
        Column("Miles", lambda leg: leg.miles_tenths / 10),
        Column("Miles from", lambda leg: leg.miles_source),
        Column("Category", lambda leg: leg.category),
        Column("Event", lambda leg: leg.event),
        Column("Purpose", lambda leg: leg.purpose),
        Column("Parking", lambda leg: leg.parking_cents, is_money=True),
        Column("Tolls", lambda leg: leg.tolls_cents, is_money=True),
        Column("Entry", lambda leg: leg.entry_id),
    ]
    wanted = "trip_date driver from_place to_place miles_tenths miles_source category event purpose parking_cents"
    query = select(*_of(MileageLeg, f"{wanted} tolls_cents entry_id"))
    return [Sheet("Mileage", columns, _stream(session, query.order_by(MileageLeg.trip_date, MileageLeg.id)))]


def owner_hours(session: Session) -> list[Sheet]:
    columns = [
        Column("Date", lambda logged: logged.day),
        Column("Owner", lambda logged: logged.name),
        Column("Hours", lambda logged: round(logged.minutes / 60, 2)),
    ]
    query = select(OwnerHours.day, Owner.name, OwnerHours.minutes).join(Owner, Owner.id == OwnerHours.owner_id)
    return [Sheet("Owner hours", columns, _stream(session, query.order_by(OwnerHours.day, OwnerHours.id)))]


# The books


def booked_lines(session: Session) -> list[Sheet]:
    """Every line that is booked, what they add up to for each account, and apart from those the drafts, which are in
    no report."""
    on_line, on_entry = aliased(Contact), aliased(Contact)
    lines = (
        select(
            *_of(JournalEntry, "entry_date reference source channel status reverses_entry_id"),
            *_of(JournalLine, "entry_id debit_cents credit_cents description"),
            *_of(Account, "code name kind"),
            Card.serial,
            func.coalesce(on_line.name, on_entry.name).label("contact"),
        )
        .select_from(JournalLine)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .join(Account, Account.id == JournalLine.account_id)
        .outerjoin(Card, Card.id == JournalLine.card_id)
        .outerjoin(on_line, on_line.id == JournalLine.contact_id)
        .outerjoin(on_entry, on_entry.id == JournalEntry.contact_id)
        .order_by(JournalEntry.entry_date, JournalLine.entry_id, JournalLine.id)
    )
    channel_words = CHANNEL_WORDS | selling_places.names(session)
    line_columns = [
        Column("Entry", lambda line: line.entry_id),
        Column("Date", lambda line: line.entry_date),
        Column("Reference", lambda line: line.reference),
        Column("Kind", lambda line: _words(line.source.value)),
        Column("Channel", lambda line: channel_words.get(line.channel, "")),
        Column("Status", lambda line: line.status.value.capitalize()),
        Column("Account code", lambda line: line.code),
        Column("Account", lambda line: line.name),
        Column("Account type", lambda line: line.kind.value.capitalize()),
        Column("Description", lambda line: line.description),
        Column("Debit", lambda line: line.debit_cents or None, is_money=True),
        Column("Credit", lambda line: line.credit_cents or None, is_money=True),
        Column("Card", lambda line: line.serial),
        Column("Contact", lambda line: line.contact),
        Column("Reverses entry", lambda line: line.reverses_entry_id),
    ]
    debit, credit = func.sum(JournalLine.debit_cents), func.sum(JournalLine.credit_cents)
    totals = (
        select(*_of(Account, "code name kind"), debit.label("debit"), credit.label("credit"))
        .join(JournalLine, JournalLine.account_id == Account.id)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalEntry.status.in_(BOOKED_STATUSES))
        .group_by(Account.id)
        .order_by(Account.code, Account.name)
    )
    total_columns = [
        Column("Account code", lambda account: account.code),
        Column("Account", lambda account: account.name),
        Column("Account type", lambda account: account.kind.value.capitalize()),
        Column("Debits", lambda account: account.debit, is_money=True),
        Column("Credits", lambda account: account.credit, is_money=True),
        Column("Debits less credits", lambda account: account.debit - account.credit, is_money=True),
    ]
    booked = lines.where(JournalEntry.status.in_(BOOKED_STATUSES))
    drafts = lines.where(JournalEntry.status == EntryStatus.DRAFT)
    return [
        Sheet("Booked lines", line_columns, _stream(session, booked)),
        Sheet("Totals by account", total_columns, _stream(session, totals)),
        Sheet("Drafts, not booked", line_columns, _stream(session, drafts)),
    ]


def _of(model: type, names: str) -> list[Any]:
    return [getattr(model, name) for name in names.split()]


def _words(saved: str) -> str:
    return saved.replace("_", " ").capitalize()
