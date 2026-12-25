"""What each spreadsheet import is called, so cards from two sheets can be told apart in the inventory (#481).

It is the name of the file, or of the file and its tab, until a person changes it. Two imports with one name are shown
together, which is right for the same sheet with new rows. So only that gets the name of an earlier import by itself.
"""

from __future__ import annotations

from collections.abc import Collection, Sequence
from pathlib import PurePath

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import one_of
from ..errors import BookkeepingError, NotFound
from ..models import Card, InventoryImport, User
from ..permissions import Permission, require
from .card_names import name_key

LONGEST_NAME = InventoryImport.name.type.length
ROOM_FOR_NUMBER = 10  # " (2)" behind a name that is taken

# Imports from before they had names go by their file.
SHOWN_NAME = func.coalesce(func.nullif(InventoryImport.name, ""), InventoryImport.file_name)


def shown_name(row: InventoryImport) -> str:
    return row.name or row.file_name


def first_name(session: Session, file_name: str, tabs: Sequence[str], read: Sequence[str], known: list[str]) -> str:
    """``read`` are the tabs that come in, out of all ``tabs``. ``known`` are the serials of cards that are in already
    and are in this file too: with them, a file with a name we had is the same sheet with new rows."""
    earlier = _same_sheet(session, file_name, known)
    if earlier:
        return earlier
    name = PurePath(file_name).stem.strip() or file_name
    if len(tabs) > 1 and len(read) == 1:
        name = f"{name}, {read[0]}"
    name = name[: LONGEST_NAME - ROOM_FOR_NUMBER]
    standing = select(SHOWN_NAME).where(InventoryImport.undone_at.is_(None))
    taken = {name_key(each) for each in session.scalars(standing)}
    unique, number = name, 1
    while name_key(unique) in taken:
        number += 1
        unique = f"{name} ({number})"
    return unique


def _same_sheet(session: Session, file_name: str, known: list[str]) -> str | None:
    came_with = select(Card.inventory_import_id).where(one_of(Card.serial, known))
    same = select(SHOWN_NAME).where(InventoryImport.file_name == file_name, InventoryImport.id.in_(came_with))
    return session.scalar(same.order_by(InventoryImport.id.desc()).limit(1))


def rename(session: Session, user: User | None, import_id: int, name: str) -> InventoryImport:
    require(user, "rename an import", Permission.IMPORT_CARDS)
    row = session.get(InventoryImport, import_id)
    if row is None:
        raise NotFound("That import does not exist.")
    if not name.strip():
        raise BookkeepingError("Give the import a name.")
    before, row.name = shown_name(row), name.strip()
    audit.log(session, user, "cards.spreadsheet_rename", "inventory_import", row.id, f"{before}, now {row.name}")
    return row


def came_in_with(names: Collection[str]) -> ColumnElement[bool]:
    """For cards that came in with any of these. "" means the cards that no spreadsheet brought in."""
    named = select(InventoryImport.id).where(SHOWN_NAME.in_(names))
    with_import = Card.inventory_import_id.in_(named)
    return or_(with_import, Card.inventory_import_id.is_(None)) if "" in names else with_import


def names_with_cards(session: Session) -> list[str]:
    """What there is to choose from. "" is there when some cards came in another way, but not when all of them did."""
    named = select(SHOWN_NAME).join(Card, Card.inventory_import_id == InventoryImport.id).distinct()
    names = sorted(session.scalars(named), key=str.lower)
    if names and session.scalar(select(Card.id).where(Card.inventory_import_id.is_(None)).limit(1)):
        return ["", *names]
    return names


def names_by_card(session: Session, card_ids: Collection[int]) -> dict[int, str]:
    named = select(Card.id, SHOWN_NAME).join(InventoryImport, Card.inventory_import_id == InventoryImport.id)
    return {card_id: name for card_id, name in session.execute(named.where(one_of(Card.id, card_ids)))}
