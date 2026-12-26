"""Finds the table in a sheet: the heading row, under any title rows, and the rows below it."""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache

from ..card_title import read_card_title
from .fields import ALL_NAMES, FIELD_BY_KEY, NAME_FIELDS, plain_heading
from .known_exports import KNOWN_EXPORTS
from .values import is_blank, text_of

ROWS_TO_LOOK_FOR_HEADINGS = 40
ROWS_TO_JUDGE_BY = 200
LONGEST_HEADING = 60
# Enough of a title that it is a card and not any other text: a year and a set, a player and a number.
FACTS_OF_A_CARD = ("player", "year", "manufacturer", "set_name", "card_number", "print_run", "grader", "team")
SURELY_A_CARD = 2
KNOWN_HEADINGS = ALL_NAMES | {heading for export in KNOWN_EXPORTS for heading in export.fields.keys() | export.no_field}
NAMES_OF_A_CARD = {name for key in NAME_FIELDS for name in FIELD_BY_KEY[key].names}


@dataclass(frozen=True)
class Row:
    number: int  # as the spreadsheet shows it
    cells: Sequence[object]

    def __getitem__(self, column: int) -> object:
        return self.cells[column] if column < len(self.cells) else None

    @property
    def filled(self) -> list[int]:
        return [place for place, cell in enumerate(self.cells) if not is_blank(cell)]


@dataclass(frozen=True)
class Table:
    headings: list[str]  # as in the sheet, each one different: a second "Price" is "Price (2)"
    heading_row: int | None  # None when the sheet has no headings
    rows: list[Row]

    def column(self, index: int) -> list[object]:
        return [row[index] for row in self.rows if not is_blank(row[index])]


@lru_cache(maxsize=4096)
def looks_like_a_card(text: str) -> bool:
    facts = read_card_title(text)
    return sum(bool(getattr(facts, name)) for name in FACTS_OF_A_CARD) >= SURELY_A_CARD


def share_of_cards(values: Sequence[object]) -> float:
    texts = [text_of(value) for value in values[:ROWS_TO_JUDGE_BY]]
    return sum(looks_like_a_card(text) for text in texts) / len(texts) if texts else 0.0


def filled_rows(raw_rows: list[list[object]]) -> list[Row]:
    return [Row(number, cells) for number, cells in enumerate(raw_rows, start=1) if any(not is_blank(c) for c in cells)]


def table_under(rows: list[Row], heading: int) -> Table:
    """The table whose headings are ``rows[heading]``."""
    width = max(len(row.cells) for row in rows[heading:])
    headings = _headings(rows[heading], rows[heading - 1] if heading else None, width)
    # A printed sheet repeats its headings on every page.
    below = [row for row in rows[heading + 1 :] if list(row.cells) != list(rows[heading].cells)]
    return Table(headings, rows[heading].number, below)


def table_without_headings(rows: list[Row]) -> Table:
    width = max(len(row.cells) for row in rows)
    return Table([f"Column {column_letter(index)}" for index in range(width)], None, rows)


def find_table(raw_rows: list[list[object]]) -> Table | None:
    """None when there is neither a heading we know nor a column of card titles."""
    rows = filled_rows(raw_rows)
    found = _heading_row(rows)
    if found is not None:
        return table_under(rows, found)
    first = next((place for place, row in enumerate(rows[:ROWS_TO_LOOK_FOR_HEADINGS]) if _has_a_card(row)), None)
    if first is None:
        return None
    sample = rows[first:][:ROWS_TO_JUDGE_BY]
    if sum(map(_has_a_card, sample)) * 2 < len(sample):
        return None
    width = max(len(row.cells) for row in rows)
    above = rows[first - 1] if first else None
    if above and len(above.filled) > 1 and all(isinstance(above[index], str) for index in above.filled):
        return Table(_headings(above, None, width), above.number, rows[first:])
    return table_without_headings(rows[first:])


def _has_a_card(row: Row) -> bool:
    return any(isinstance(cell, str) and " " in cell and looks_like_a_card(text_of(cell)) for cell in row.cells)


def _heading_row(rows: list[Row]) -> int | None:
    """The row with the most headings we know. One is enough only when it names the cards."""
    best, most = None, 0
    for place, row in enumerate(rows[:ROWS_TO_LOOK_FOR_HEADINGS]):
        known = _known_headings(row)
        if len(known) > most and (len(known) > 1 or known & NAMES_OF_A_CARD):
            best, most = place, len(known)
    return best


def _known_headings(row: Row) -> set[str]:
    texts = [cell for cell in row.cells if isinstance(cell, str) and len(cell) <= LONGEST_HEADING]
    return {plain_heading(text) for text in texts} & KNOWN_HEADINGS


def _headings(row: Row, above: Row | None, width: int) -> list[str]:
    names = [text_of(row[index]) for index in range(width)]
    repeated = {name for name, times in Counter(names).items() if name and times > 1}
    if repeated and above and len(above.filled) > 1:
        # Two rows of headings: "Purchase" and "Sale" above, "Date" and "Price" under each.
        group = ""
        for index in range(width):
            group = text_of(above[index]) or group
            if names[index] in repeated:
                names[index] = f"{group} {names[index]}".strip()
    seen: Counter[str] = Counter()
    for index, name in enumerate(names):
        name = name or f"Column {column_letter(index)}"
        seen[name] += 1
        names[index] = name if seen[name] == 1 else f"{name} ({seen[name]})"
    return names


def column_letter(index: int) -> str:
    """0 is A, 26 is AA, as Excel names them."""
    letters = ""
    index += 1
    while index:
        index, place = divmod(index - 1, 26)
        letters = chr(ord("A") + place) + letters
    return letters
