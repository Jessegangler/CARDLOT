"""Delete one person's data on request (#446): their name goes, the amounts, dates and entries stay.

The books must be kept, so nothing booked is deleted. The name is replaced by ``DELETED_NAME`` in every text CARDLOT
keeps, also in posted and locked entries, in bank lines and in History. This is the one thing that may change those.

A buyer can have the name of a player on a card, so nothing is replaced unseen: ``find`` lists every place, and
only the ones a person ticked are changed. The columns are read from the models, so a new table is searched too.

docs/DELETE_A_PERSON.md says what goes and what stays. Keep it true: the privacy policy uses it (#448).
"""

from __future__ import annotations

import html
import io
import json
import logging
import os
import re
import secrets
import zipfile
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import JSON, Column, Enum, Select, String, Table, and_, delete, select, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..imports.spreadsheet import is_xlsx
from ..models import (
    AuditLog,
    Base,
    Card,
    Consignment,
    Contact,
    FeedLine,
    LotChange,
    LowValueLotShare,
    LowValueMove,
    LowValuePile,
    MatchRule,
    SatTooLongRung,
    User,
    WaitingSale,
)
from ..permissions import Permission, require
from . import consignments, feeds, lot_shares
from .backups import UNFINISHED_SUFFIX
from .card_names import name_key
from .known_names import DELETED_NAME
from .uploads import UPLOADS_FOLDER

logger = logging.getLogger(__name__)

MIN_NAME_LENGTH = 3
LOT_LENGTH = LotChange.from_lot.type.length
SHOWN_AROUND = 80  # letters before and after the name
# Shorter columns hold a state, a code or a teammate's name, never a customer's.
LONGEST_OTHER_TEXT = 40

# About the business, its team and its settings, or names that other rows are matched by.
LEFT_OUT_TABLES = {
    *("users", "auth_tokens", "password_links", "second_steps", "recovery_codes", "sign_in_tries"),
    *("business_roles", "paper_agreements", "board_people"),
    *("accounts", "business_profile", "business_choices", "view_settings", "notification_settings"),
    *("alert_addresses", "alert_choices", "alert_times", "alert_emails"),
    *("bank_connections", "ebay_connections", "ebay_sign_ins", "ebay_required_details", "restore_notes"),
    *("sabo_watch_settings", "sabo_findings", "sabo_checks", "sat_too_long_rung"),
    *("lot_changes", "low_value_lot_shares", "low_value_piles", "purchase_forms"),
}
# Of these tables only the named columns: the others say what a card is, or who did something.
ONLY_COLUMNS = {
    "audit_log": {"detail"},
    "cards": {"notes", "extra_fields"},
    "feed_lines": {"description", "dedup_key", "note", "flag"},
    "inventory_imports": {"file_name", "name"},
    "low_value_moves": {"note"},
    "notifications": {"title", "body"},
    "payouts": {"failed_checks"},
    "payout_lines": {"description", "hold_reason", "review_reason"},
}
WHERE = {
    "audit_log": "History",
    "calendar_events": "Calendar",
    "card_show_buys": "Card show",
    "card_show_drafts": "Card show, half typed",
    "card_show_sales": "Card show",
    "cards": "Card",
    "consignments": "Consignment",
    "contacts": "Contacts",
    "documents": "Document name",
    "feed_lines": "Bank line",
    "journal_entries": "Booked entry",
    "journal_lines": "Booked entry",
    "match_rules": "Bank rule",
    "notifications": "Notification",
    "purchase_drafts": "Purchase, half typed",
    "receipts": "Receipt name",
    "sales": "Sale",
    "sticky_notes": "Note",
    "todos": "To-do",
    "waiting_sales": "Sale waiting for payment",
    "worker_payments": "Payment to a contractor",
    "workers": "Workers",
}
ANYWHERE_ELSE = "Somewhere else in CARDLOT"
UPLOADED_FILE = "Uploaded file"
OLD_LOT_NAME = "Old name of a lot"
OLD_LOTS_KEY = "old-lot-names"
# These are about people, never about what is on a card.
ABOUT_PEOPLE = {"contacts", "feed_lines", "match_rules", "workers"}


@dataclass(frozen=True)
class Place:
    """One text with the name in it. ``sure`` is False when it may be a player's name on a card instead."""

    key: str
    where: str
    text: str
    sure: bool


@dataclass(frozen=True)
class Found:
    places: list[Place]
    # Lots and piles in use with the name. Cards are matched by those, so a person renames them.
    rename_by_hand: list[str]


@dataclass(frozen=True)
class _Cell:
    table: Table
    column: Column
    row_id: tuple
    value: str | list | dict

    @property
    def key(self) -> str:
        return ":".join([self.table.name, self.column.name, *map(str, self.row_id)])


def find(session: Session, user: User | None, name: str, files_dir: Path | None) -> Found:
    require(user, "delete a person's data", Permission.ACCOUNT)
    pattern = _pattern(_checked(session, name))
    on_a_card = any(
        pattern.search(text) for row in session.execute(select(Card.player, Card.description)) for text in row
    )
    places = [_place(cell, pattern, on_a_card) for cell in _cells(session, pattern)]
    places += [Place(_file_key(path), UPLOADED_FILE, path.name, not on_a_card) for path in _files(files_dir, pattern)]
    if old_lots := _old_lots(session, pattern):
        places.append(Place(OLD_LOTS_KEY, OLD_LOT_NAME, ", ".join(old_lots), not on_a_card))
    piles = {pile for pile in session.scalars(select(LowValuePile.name)) if pattern.search(pile)}
    return Found(places, sorted(piles | _lots_in_use(session, pattern)))


def delete_from_books(session: Session, user: User | None, name: str, keys: set[str]) -> int:
    """Replaces the name in the ticked places of the database. Answers in how many. The files come after the commit
    (``delete_from_files``), because a file can't be rolled back."""
    require(user, "delete a person's data", Permission.ACCOUNT)
    name = _checked(session, name)
    _refuse_unfinished_business(session, name)
    pattern = _pattern(name)
    done = 0
    for cell in list(_cells(session, pattern)):
        if cell.key in keys:
            _replace(session, cell, pattern)
            done += 1
    if OLD_LOTS_KEY in keys and _old_lots(session, pattern):
        _replace_old_lots(session, pattern)
        done += 1
    # Without the name, or History would hold it again.
    audit.log(session, user, "person.delete", "person", "", f"{done + _count_files(keys)} places")
    session.flush()
    session.expire_all()
    return done


def delete_from_files(name: str, keys: set[str], files_dir: Path | None) -> int:
    pattern = _pattern(name)
    done = 0
    for path in list(_files(files_dir, pattern)):
        if _file_key(path) in keys:
            try:
                unfinished = path.with_name(path.name + UNFINISHED_SUFFIX)
                unfinished.write_bytes(_without_name(path.read_bytes(), pattern))
                os.replace(unfinished, path)
            except OSError:  # open in Excel, for one. The screen shows that the name is still in it.
                logger.warning("Could not take a name out of the uploaded file %s.", path.name)
                continue
            done += 1
    return done


# The name


def _checked(session: Session, name: str) -> str:
    name = " ".join(name.split())
    if len(name) < MIN_NAME_LENGTH or not any(letter.isalnum() for letter in name):
        raise BookkeepingError("Type the person's full name.")
    pattern = _pattern(name)
    if pattern.search(DELETED_NAME):
        raise BookkeepingError(f'"{DELETED_NAME}" is what CARDLOT writes in place of a name.')
    if any(pattern.fullmatch(text) for user in session.scalars(select(User)) for text in _names_of(user)):
        raise BookkeepingError("That is someone who signs in to this CARDLOT. This is for customers and sellers.")
    return name


def _names_of(user: User) -> tuple[str, str]:
    return user.username, user.display_name


def _pattern(name: str) -> re.Pattern[str]:
    """The name as whole words, whatever its capitals, the spaces between its words or the kind of apostrophe."""
    words = (re.sub("['’]", "['’]", re.escape(word)) for word in name.split())
    return re.compile(r"(?<!\w)" + r"[ \t\xa0]+".join(words) + r"(?!\w)", re.IGNORECASE)


def _refuse_unfinished_business(session: Session, name: str) -> None:
    """They can still be reached only while CARDLOT knows who they are."""
    pattern = _pattern(name)
    waiting = select(WaitingSale.buyer_name).where(
        WaitingSale.cancelled_at.is_(None), WaitingSale.paid_sale_id.is_(None)
    )
    if any(pattern.search(buyer) for buyer in session.scalars(waiting)):
        raise BookkeepingError("A sale to them still waits for payment. Mark it paid or cancel it first.")
    theirs = {contact.id for contact in session.scalars(select(Contact)) if _is_about(contact, pattern)}
    if not theirs:
        return
    deals = session.scalars(select(Consignment).where(Consignment.contact_id.in_(theirs))).all()
    has_cards = any(consignments.is_open(row) for deal in deals for row in deal.cards) or any(
        consignments.pile_so_far(session, pile).left for deal in deals for pile in deal.piles
    )
    owed = any(
        cents and contact_id in theirs
        for direction in consignments.ConsignmentDirection
        for contact_id, cents in consignments.balances(session, direction).items()
    )
    if has_cards or owed:
        raise BookkeepingError("A consignment with them is still open. Give the cards back and settle up first.")


def _is_about(contact: Contact, pattern: re.Pattern[str]) -> bool:
    return bool(pattern.search(contact.name) or pattern.search(contact.reach))


# In the database


def _searched(table: Table) -> list[Column]:
    if table.name in LEFT_OUT_TABLES:
        return []
    only = ONLY_COLUMNS.get(table.name)
    return [column for column in table.columns if _holds_words(column) and (only is None or column.name in only)]


def _holds_words(column: Column) -> bool:
    """Not a link, a code or one of a few choices."""
    if column is FeedLine.__table__.c.dedup_key:
        return True  # the bank's words are in it, also when the line shows those of the live feed
    if column.primary_key or column.foreign_keys or column.unique or isinstance(column.type, Enum):
        return False
    if isinstance(column.type, String):
        return column.type.length is None or column.type.length > LONGEST_OTHER_TEXT
    return isinstance(column.type, JSON)


def _cells(session: Session, pattern: re.Pattern[str]) -> Iterator[_Cell]:
    for table in Base.metadata.sorted_tables:
        columns = _searched(table)
        if not columns:
            continue
        ids = list(table.primary_key.columns)
        for row in session.execute(select(*ids, *columns)).all():
            for column, value in zip(columns, row[len(ids) :], strict=True):
                if value and any(pattern.search(text) for text in _texts(value)):
                    yield _Cell(table, column, tuple(row[: len(ids)]), value)


def _texts(value: str | list | dict) -> list[str]:
    texts: list[str] = []
    _in_words(value, lambda text: texts.append(text) or text)
    return texts


def _in_words(value: object, change: Callable[[str], str]) -> object:
    """``value`` with ``change`` done to each text in it. Some text columns hold JSON, where é can be written as
    \\u00e9, so that is opened first."""
    if isinstance(value, str):
        if value.startswith(("[", "{")):
            try:
                return json.dumps(_in_words(json.loads(value), change))
            except ValueError:
                pass
        return change(value)
    if isinstance(value, list):
        return [_in_words(each, change) for each in value]
    if isinstance(value, dict):
        return {key: _in_words(each, change) for key, each in value.items()}
    return value


def _place(cell: _Cell, pattern: re.Pattern[str], on_a_card: bool) -> Place:
    text = next(text for text in _texts(cell.value) if pattern.search(text))
    if cell.column is FeedLine.__table__.c.dedup_key:
        text = next(part for part in text.split("|") if pattern.search(part))
    found = pattern.search(text)
    start, end = max(found.start() - SHOWN_AROUND, 0), found.end() + SHOWN_AROUND
    said_who = text[: found.start()].rstrip().lower().endswith((" to", " from")) or found[0] == text.strip()
    sure = not on_a_card or said_who or cell.table.name in ABOUT_PEOPLE
    return Place(cell.key, WHERE.get(cell.table.name, ANYWHERE_ELSE), text[start:end].strip(), sure)


def _replace(session: Session, cell: _Cell, pattern: re.Pattern[str]) -> None:
    this_row = and_(*(column == value for column, value in zip(cell.table.primary_key, cell.row_id, strict=True)))
    if cell.table is MatchRule.__table__ and cell.column.name == "pattern":
        session.execute(delete(cell.table).where(this_row))  # it only looked for this person
        return
    if cell.column is FeedLine.__table__.c.dedup_key:
        session.execute(update(cell.table).where(this_row).values(dedup_key=feeds.key_without_words(cell.value)))
        return
    value = _in_words(cell.value, lambda text: pattern.sub(DELETED_NAME, text))
    if isinstance(cell.column.type, String) and cell.column.type.length:
        value = value[: cell.column.type.length]
    values = {cell.column.name: value}
    if cell.table is Contact.__table__ and cell.column.name == "name":
        values["reach"] = ""  # their phone number, email or handle
    session.execute(update(cell.table).where(this_row).values(values))


# Lots. Cards are matched by a lot's name, so a person renames one that is in use. The names it had before go here.


def _lots_in_use(session: Session, pattern: re.Pattern[str]) -> set[str]:
    lots = {*session.scalars(select(Card.lot).distinct())}
    lots |= {share.lot for share in lot_shares.lot_shares(session).values() if share.cost_cents}
    return {lot for lot in lots if pattern.search(lot)}


def _old_lots(session: Session, pattern: re.Pattern[str]) -> list[str]:
    """Empty while a lot in use has the name: the old names must keep leading to that one."""
    if _lots_in_use(session, pattern):
        return []
    columns = (LotChange.from_lot, LotChange.to_lot, LowValueMove.lot, LowValueLotShare.lot, SatTooLongRung.lot)
    lots = {lot for column in columns for lot in session.scalars(select(column))}
    lots |= {row.object_id for row in session.scalars(_history_of_lots())}
    return sorted(lot for lot in lots if pattern.search(lot))


def _history_of_lots() -> Select[tuple[AuditLog]]:
    """The only rows of History whose ``object_id`` is a name. In others it is a number that the code looks up."""
    return select(AuditLog).where(AuditLog.object_type == "lot")


def _replace_old_lots(session: Session, pattern: re.Pattern[str]) -> None:
    """With a code of its own, so that two people's lots don't become one. A split lot is still known by it."""
    stand_in = f"{DELETED_NAME} {secrets.token_hex(3)}"

    def clean(lot: str) -> str:
        return pattern.sub(stand_in, lot)[:LOT_LENGTH]

    for change in session.scalars(select(LotChange)):
        if pattern.search(change.from_lot) or pattern.search(change.to_lot):
            change.from_lot, change.to_lot = clean(change.from_lot), clean(change.to_lot)
            # Only an undo needs these, and it is refused now (lot_changes.undo_change).
            change.details = json.dumps(json.loads(change.details) | {"before": {}, "after": {}})
    for move in session.scalars(select(LowValueMove)):
        move.lot = clean(move.lot)
    for share in session.scalars(select(LowValueLotShare)):
        if pattern.search(share.lot):
            share.lot = clean(share.lot)
            share.lot_key = name_key(share.lot)
    for logged in session.scalars(_history_of_lots()):
        logged.object_id = clean(logged.object_id)[: AuditLog.object_id.type.length]
    for rung in session.scalars(select(SatTooLongRung)):
        if pattern.search(rung.lot):
            session.delete(rung)
    session.flush()


# In the kept copies of uploaded files


def _file_key(path: Path) -> str:
    return f"{UPLOADS_FOLDER}:{path.name}"


def _count_files(keys: set[str]) -> int:
    return sum(key.startswith(f"{UPLOADS_FOLDER}:") for key in keys)


def _files(files_dir: Path | None, pattern: re.Pattern[str]) -> Iterator[Path]:
    if files_dir is None:
        return
    for path in sorted((files_dir / UPLOADS_FOLDER).glob("*")):
        if path.is_file() and not path.name.endswith(UNFINISHED_SUFFIX):
            data = path.read_bytes()
            try:
                has_name = _without_name(data, pattern) != data
            except (zipfile.BadZipFile, UnicodeDecodeError):  # one damaged file must not stop the rest
                logger.warning("Could not look for a name in the uploaded file %s.", path.name)
                continue
            if has_name:
                yield path


def _without_name(data: bytes, pattern: re.Pattern[str]) -> bytes:
    """The same bytes when the name isn't in it. Otherwise never of the same size: a backup copies a file again only
    when its size differs."""
    if is_xlsx(data):
        return _sheet_without_name(data, pattern)
    try:
        text, encoding = data.decode(), "utf-8"
    except UnicodeDecodeError:
        text, encoding = data.decode("latin-1"), "latin-1"
    cleaned, times = pattern.subn(DELETED_NAME, text)
    if not times:
        return data
    written = cleaned.encode(encoding)
    return written + b"\n" if len(written) == len(data) else written


def _sheet_without_name(data: bytes, pattern: re.Pattern[str]) -> bytes:
    """An .xlsx file is a ZIP of XML."""
    times = 0
    target = io.BytesIO()

    def clean(text: re.Match[str]) -> str:
        nonlocal times
        cleaned, found = pattern.subn(DELETED_NAME, html.unescape(text[0]))
        times += found
        return html.escape(cleaned, quote=False) if found else text[0]

    with zipfile.ZipFile(io.BytesIO(data)) as sheet, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as cleaned:
        for part in sheet.infolist():
            content = sheet.read(part)
            if part.filename.endswith(".xml"):
                content = re.sub(r"(?<=>)[^<>]+(?=<)", clean, content.decode()).encode()
            cleaned.writestr(part, content)
    if not times:
        return data
    written = target.getvalue()
    if len(written) == len(data):
        with zipfile.ZipFile(target, "a") as cleaned:
            cleaned.comment = b" "
        written = target.getvalue()
    return written
