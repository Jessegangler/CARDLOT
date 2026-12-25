"""A whole file read as an inventory: its sheets, their columns, the cards, the totals and what needs a look."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum

from ...errors import ImportRefused
from .drafts import CardDraft, ProblemRow, SheetCards, read_cards
from .fields import COST_FIELDS, NAME_FIELDS
from .files import RawSheet, read_sheets
from .matching import SheetMatch, match_columns, settle_price_per_card
from .tables import Table, find_table, share_of_cards

SOLD_SHEET_NAME = re.compile(r"(?<!not )(?<!for )\b(?:sold|sales)\b", re.IGNORECASE)
# Fields that only a sheet of cards has. "Year" or "Set" alone can be anything.
FIELDS_OF_A_CARD = {
    *("player", "set_name", "insert_name", "variation", "card_number", "sport", "print_run", "grader", "grade"),
    "cert_number",
}
FIELDS_OF_STOCK = {
    *("group_count", "status", "location", "listed_price_cents", "listed_date", "sheet_sold_price_cents"),
    *("sheet_sold_date", "ebay_item_id", "own_number", "lot", "is_sold", "is_listed"),
}
SHARE_OF_CARD_TITLES = 0.2


class SheetKind(StrEnum):
    INVENTORY = "inventory"
    SOLD = "sold"
    NOT_INVENTORY = "not_inventory"


@dataclass(frozen=True)
class SheetPreview:
    name: str
    kind: SheetKind
    is_read: bool
    reason: str  # why it is not read, or "" when it is
    table: Table | None = None
    match: SheetMatch | None = None
    result: SheetCards = field(default_factory=SheetCards)


@dataclass(frozen=True)
class FilePreview:
    sheets: list[SheetPreview]
    warnings: list[str]

    @property
    def cards(self) -> list[CardDraft]:
        return [card for sheet in self.sheets for card in sheet.result.cards]

    @property
    def problems(self) -> list[ProblemRow]:
        return [problem for sheet in self.sheets for problem in sheet.result.problems]


def read_file(
    data: bytes,
    file_name: str,
    chosen_sheets: Sequence[str] | None = None,
    corrections: Mapping[str, Mapping[int, str | None]] | None = None,
    day_first: bool | None = None,
) -> FilePreview:
    """``corrections`` are a person's own column choices: sheet name -> column -> field. ``chosen_sheets`` are read even
    when they don't look like an inventory. Without a choice, every visible sheet that looks like one is read."""
    raw_sheets = read_sheets(data, file_name)
    corrections = corrections or {}
    unknown = ({*(chosen_sheets or ()), *corrections}) - {sheet.name for sheet in raw_sheets}
    if unknown:
        raise ImportRefused(f"{file_name} has no sheet called {', '.join(sorted(unknown))}.")
    sheets = [_read_sheet(raw, chosen_sheets, corrections.get(raw.name, {}), day_first) for raw in raw_sheets]
    if not any(sheet.result.cards or sheet.result.problems for sheet in sheets):
        raise ImportRefused(
            f"We couldn't find any cards in {file_name}. We look for a list with one card per row, such as a column "
            "with card titles or players. If this is your inventory, check that it's the right file. Nothing was saved."
        )
    return FilePreview(sheets, _same_cards_twice(sheets))


def _read_sheet(
    raw: RawSheet, chosen: Sequence[str] | None, corrections: Mapping[int, str | None], day_first: bool | None
) -> SheetPreview:
    table = find_table(raw.rows)
    if table is None or not table.rows:
        return SheetPreview(raw.name, SheetKind.NOT_INVENTORY, False, "It has no list of cards.")
    is_sold_sheet = bool(SOLD_SHEET_NAME.search(raw.name))
    match = settle_price_per_card(match_columns(table, is_sold_sheet, corrections), table)
    is_picked = chosen is not None and raw.name in chosen
    has_names = any(key in match.index_of for key in NAME_FIELDS)
    if not has_names or not (is_picked or corrections or _is_about_cards(table, match)):
        reason = "It doesn't look like a list of cards."
        return SheetPreview(raw.name, SheetKind.NOT_INVENTORY, False, reason, table, match)
    kind = SheetKind.SOLD if is_sold_sheet else SheetKind.INVENTORY
    if chosen is not None and not is_picked:
        return SheetPreview(raw.name, kind, False, "You left it out.", table, match)
    if chosen is None and raw.hidden:
        return SheetPreview(raw.name, kind, False, "It is hidden in the file.", table, match)
    result = read_cards(raw.name, table, match, is_sold_sheet, day_first)
    return SheetPreview(raw.name, kind, True, "", table, match, result)


def _is_about_cards(table: Table, match: SheetMatch) -> bool:
    """A bank statement or a list of expenses has descriptions and amounts too."""
    if match.export:
        return True
    fields = match.index_of
    if len(FIELDS_OF_A_CARD & set(fields)) > 1:
        return True
    if "player" in fields and len(FIELDS_OF_STOCK & set(fields)) > 1:
        return True
    if "description" not in fields:
        return False
    index = fields["description"]
    if "card" in table.headings[index].casefold() or share_of_cards(table.column(index)) >= SHARE_OF_CARD_TITLES:
        return True
    has_cost = bool(set(COST_FIELDS) & set(fields))
    return has_cost and len(FIELDS_OF_STOCK & set(fields)) > 1


def _same_cards_twice(sheets: list[SheetPreview]) -> list[str]:
    """Many people copy a card to "Sold" and leave it in the first sheet too. It would count double."""
    first_seen: dict[tuple, str] = {}
    twice: dict[tuple[str, str], int] = {}
    for sheet in sheets:
        for card in sheet.result.cards:
            key = _identity(card)
            other = first_seen.setdefault(key, sheet.name)
            if other != sheet.name:
                twice[other, sheet.name] = twice.get((other, sheet.name), 0) + 1
    return [
        f'{count} cards on "{second}" are also on "{first}". They count twice unless you leave one sheet out.'
        for (first, second), count in twice.items()
    ]


def _identity(card: CardDraft) -> tuple:
    if card.own_number:
        return ("own number", card.own_number, str(card.details["description"]).casefold())
    details = card.details
    if details.get("cert_number"):
        return ("cert", details["cert_number"])
    return (str(details["description"]).casefold(), details["cost_cents"], details.get("purchase_date"))
