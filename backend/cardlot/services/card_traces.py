"""What was done with the cards of a spreadsheet import since they came in (#433). An undo is only for cards that
nobody touched.

Two things show it. The card itself is compared with a fingerprint made when it came in. And every table is searched
for a link to the card: the tables are read from the models, so a new one is covered without a change here.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Collection, Iterator, Mapping

from sqlalchemy import JSON, Column, ColumnElement, Text, cast, select
from sqlalchemy.orm import Session

from ..models import AuditLog, Base, Card, CardKind
from .card_names import NAME_COLUMNS, name_key

CARDS = Card.__table__
# Set by the import itself, and not about the card.
NOT_COMPARED = {"id", "serial", "inventory_import_id", "import_fingerprint"}
# Another card's edit can change the capitals of these (``card_names.use_one_spelling``).
NAMES = {column.key for column in NAME_COLUMNS}
# Some tables keep their cards inside JSON, by id or by serial.
CARD_IDS_IN_JSON = re.compile(r'"(?:card_id|cardId)": ?(\d+)|"card_ids": ?\[([\d, ]*)\]')
SERIALS_IN_JSON = re.compile(r'"serial": ?"([^"]+)"')  # whatever letters the business has picked for them

WHAT_HAPPENED = {
    "sale_items": "sold",
    "payout_lines": "in a payout",
    "ebay_group_orders": "sold on eBay",
    "journal_lines": "in Bookkeeping",
    "card_photos": "has a photo",
    "grading_cards": "in a grading submission",
    "consignment_cards": "in a consignment",
    "whatnot_show_cards": "in a Whatnot show",
    "whatnot_show_plans": "in a planned Whatnot show",
    "waiting_sales": "in a sale waiting for payment",
    "card_show_drafts": "in a sale being typed at a card show",
    "lot_changes": "in a lot that was split, joined or renamed",
    "restored_cards": "changed by a restore",
    "sealed_openings": "opened",
}
CHANGED = "changed or listed"
ANYTHING_ELSE = "used somewhere else in CARDLOT"


def fingerprint(card: Mapping[str, object]) -> str:
    """The same for a card with the same details. Blank ones are skipped, so a column that a later version of CARDLOT
    adds to every card doesn't make them all look changed. "Sports card" counts as blank: it is what every card was
    before there were kinds (#436)."""
    filled = {
        name: name_key(str(value)) if name in NAMES else value
        for name, value in card.items()
        if value and name not in NOT_COMPARED and (name, value) != ("kind", CardKind.SPORTS)
    }
    return hashlib.sha256(json.dumps(filled, sort_keys=True, default=str).encode()).hexdigest()


def fingerprint_of_new(card: Card) -> str:
    return fingerprint({column.name: getattr(card, column.name) for column in CARDS.columns})


def what_happened(session: Session, import_id: int) -> dict[str, str]:
    """The serials of the import's cards that something was done with since, and what, in a few words."""
    return done_with(session, CARDS.c.inventory_import_id == import_id)


def done_with(session: Session, which: ColumnElement[bool], besides: Collection[str] = ()) -> dict[str, str]:
    """The same for other cards that got a fingerprint when they came in. ``besides``: tables that don't count."""
    cards = session.execute(select(CARDS).where(which)).mappings().all()
    found: dict[str, str] = {}
    serial_of = {card["id"]: card["serial"] for card in cards}
    serials = set(serial_of.values())
    for table, card_id, serial in _mentions(session, which):
        mentioned = serial_of.get(card_id, serial)
        if mentioned in serials and table not in besides:
            found.setdefault(mentioned, WHAT_HAPPENED.get(table, ANYTHING_ELSE))
    for card in cards:
        if fingerprint(card) != card["import_fingerprint"]:
            found.setdefault(card["serial"], CHANGED)
    return dict(sorted(found.items()))


def _mentions(session: Session, which: ColumnElement[bool]) -> Iterator[tuple[str, int, str]]:
    """Every link from another table to one of the cards: the table, and the card's id or its serial."""
    ids = select(CARDS.c.id).where(which)
    for table in Base.metadata.sorted_tables:
        if table in (CARDS, AuditLog.__table__):
            continue
        for column in table.columns:
            if column.references(CARDS.c.id):
                for card_id in session.scalars(select(column).where(column.in_(ids)).distinct()):
                    yield table.name, card_id, ""
            elif isinstance(column.type, JSON | Text):
                yield from ((table.name, *mention) for mention in _in_json(session, column))


def _in_json(session: Session, column: Column) -> Iterator[tuple[int, str]]:
    text = cast(column, Text)
    for content in session.scalars(select(text).where(text.like('%"card%') | text.like('%"serial"%'))):
        for one, several in CARD_IDS_IN_JSON.findall(content):
            yield from ((int(card_id), "") for card_id in (one or several).split(",") if card_id.strip())
        yield from ((0, serial) for serial in SERIALS_IN_JSON.findall(content))
