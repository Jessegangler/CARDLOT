"""Works out which CARDLOT field each column is, by plain rules: what it was last time, a known export, then the
heading, then the cells.

Two columns never become the same field quietly: the better match gets it, and the other one says so.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from enum import StrEnum

from ...errors import ImportRefused
from .fields import (
    COST_FIELDS,
    FIELD_BY_KEY,
    FIELDS,
    LISTED_FIELDS,
    SOLD_FIELDS,
    UNCLEAR_HEADINGS,
    WORDS_WE_HAVE_NO_FIELD_FOR,
    Holds,
    fields_named,
    plain_heading,
)
from .known_exports import BUYER_HEADINGS, LEAVE_OUT, KnownExport, known_export
from .tables import Row, Table, share_of_cards
from .values import EXCEL_DAYS, read_count, read_date, read_money, text_of

CELLS_TO_JUDGE_BY = 300
SAMPLES_SHOWN = 3
LONGEST_SAMPLE = 60
# Cells that must fit before a heading is believed. Low, so a few slips don't lose the column.
FIT_FOR_A_HEADING = 0.5
FIT_WITHOUT_ONE = 0.8

EBAY_NUMBER = re.compile(r"[1-4]\d{11}")
CERT = re.compile(r"(?:[A-Z]{1,4}[ -]?)?\d{5,12}", re.IGNORECASE)
PRINT_RUN = re.compile(r"#?\d{0,5}\s?(?:/|of)\s?\d{1,5}|\d{1,5}", re.IGNORECASE)
YEAR = re.compile(r"(?:19|20)\d{2}")
GRADED = re.compile(r"(?:PSA|BGS|SGC|CGC|CSG|Beckett|HGA|TAG)\b.*\d.*|raw|ungraded", re.IGNORECASE)
YES_NO = {"yes", "no", "y", "n", "x", "true", "false", "✓", "0", "1"}
SPORTS = {"baseball", "basketball", "football", "hockey", "soccer", "wrestling", "boxing", "mma", "golf", "racing"}
SOLD_WORDS = {"sold", "sale", "sales", "net", "payout", "proceeds"}
LISTED_WORDS = {"listed", "listing", "list", "asking", "ask"}
SHORTEST_WORD_TO_GO_BY = 4
NO_HEADING = re.compile(r"Column [A-Z]{1,3}")
SECOND_OF_A_NAME = re.compile(r" \(\d+\)$")
# Heading -> field, as a person said yes to it before.
Layout = Mapping[str, str | None]


class Sureness(StrEnum):
    SURE = "sure"
    GUESS = "guess"
    NONE = "none"


@dataclass(frozen=True)
class ColumnMatch:
    index: int
    heading: str
    field: str | None  # a key of fields.py, LEAVE_OUT, or None: kept on the card as an extra field
    sureness: Sureness
    why: str
    samples: list[str]
    chosen_by_person: bool = False
    as_last_time: bool = False


@dataclass(frozen=True)
class SheetMatch:
    columns: list[ColumnMatch]
    export: KnownExport | None
    warnings: list[str]

    @property
    def index_of(self) -> dict[str, int]:
        return {column.field: column.index for column in self.columns if column.field and column.field != LEAVE_OUT}


def match_columns(
    table: Table, is_sold_sheet: bool, corrections: Mapping[int, str | None], last_time: Layout | None = None
) -> SheetMatch:
    """``corrections`` are a person's own choices, by column. They always win. ``last_time`` comes next."""
    return _Matcher(table, is_sold_sheet, corrections, last_time or {}).match()


class _Matcher:
    def __init__(
        self, table: Table, is_sold_sheet: bool, corrections: Mapping[int, str | None], last_time: Layout
    ) -> None:
        self.table = table
        self.is_sold_sheet = is_sold_sheet
        self.corrections = corrections
        self.last_time = last_time
        self.plain = [plain_heading(SECOND_OF_A_NAME.sub("", heading)) for heading in table.headings]
        self.cells = [table.column(index)[:CELLS_TO_JUDGE_BY] for index in range(len(table.headings))]
        self.export = known_export(set(self.plain))
        self.matches: dict[int, ColumnMatch] = {}
        self.warnings: list[str] = []

    def match(self) -> SheetMatch:
        self._take_corrections()
        self._take_last_time()
        self._take_known_export()
        self._take_headings()
        self._take_unclear_headings()
        self._take_card_titles()
        self._take_similar_headings()
        self._take_by_cells()
        for index in range(len(self.plain)):
            if index not in self.matches:
                self._leave(index, "No field for this one. It stays on each card as an extra field.")
        return SheetMatch([self.matches[index] for index in sorted(self.matches)], self.export, self.warnings)

    # The steps, from the surest to the least sure. Each one only looks at columns that have no answer yet.

    def _take_corrections(self) -> None:
        for index, key in self.corrections.items():
            if not 0 <= index < len(self.plain):
                raise ImportRefused(f"There is no column {index + 1} in this sheet.")
            if key and key != LEAVE_OUT and key not in FIELD_BY_KEY:
                raise ImportRefused(f"There is no field called {key}.")
            if key in self._taken():
                raise ImportRefused(f"Two columns are set to {FIELD_BY_KEY[key].label}. Pick one of them.")
            self._set(index, key or None, Sureness.SURE, "You chose this.", by_person=True)

    def _take_last_time(self) -> None:
        for index in self._open():
            heading = self.table.headings[index]
            if heading not in self.last_time:
                continue
            key = self.last_time[heading]
            if key in FIELD_BY_KEY:
                self._claim(index, key, Sureness.SURE, "As last time.")
            elif key in (None, LEAVE_OUT):  # else a field that CARDLOT no longer has
                self._set(index, key, Sureness.SURE, "As last time.")
            else:
                continue
            self.matches[index] = replace(self.matches[index], as_last_time=self.matches[index].field == key)

    def _take_known_export(self) -> None:
        if self.export is None:
            return
        for index in self._open():
            plain = self.plain[index]
            if plain.startswith(BUYER_HEADINGS):
                self._set(index, LEAVE_OUT, Sureness.SURE, "Buyers' details are not brought in.")
            elif plain in self.export.no_field:
                self._leave(index, f"A column of {self.export.name}. It stays on each card as an extra field.")
            elif plain in self.export.fields:
                self._claim(index, self.export.fields[plain], Sureness.SURE, f"A column of {self.export.name}.")

    def _take_headings(self) -> None:
        """Headings with one meaning first, and of two for one field the likelier heading, then the fuller column."""
        candidates = []
        for index in self._open():
            if self.plain[index] in UNCLEAR_HEADINGS:
                continue
            named = fields_named(self.plain[index])
            fitting = [field for field in named if self._fits(index, field.holds, FIT_FOR_A_HEADING)]
            if fitting:
                place = fitting[0].names.index(self.plain[index])
                candidates.append((len(named) > 1, place, -len(self.cells[index]), index, fitting))
        for several_meanings, _place, _filled, index, fitting in sorted(candidates, key=lambda each: each[:4]):
            free = [field for field in fitting if field.key not in self._taken()]
            field = (free or fitting)[0]
            sureness = Sureness.GUESS if several_meanings and len(fitting) > 1 else Sureness.SURE
            self._claim(index, field.key, sureness, f"The heading is a usual name for {field.label}.")

    def _take_unclear_headings(self) -> None:
        for index in self._open():
            if self.plain[index] not in UNCLEAR_HEADINGS:
                continue
            key = self._meaning_here(index)
            if key and self._fits(index, FIELD_BY_KEY[key].holds, FIT_FOR_A_HEADING):
                why = f"Going by the other columns, this is {FIELD_BY_KEY[key].label}."
                self._claim(index, key, Sureness.GUESS, why)

    def _meaning_here(self, index: int) -> str | None:
        """What "Price" or "Date" means, given the columns that are clear."""
        taken = self._taken()
        first_sold = min((place for place, match in self.matches.items() if match.field in SOLD_FIELDS), default=None)
        about_the_sale = self.is_sold_sheet or (first_sold is not None and index > first_sold)
        cost_is_known = bool(taken & set(COST_FIELDS))
        match self.plain[index]:
            case "name":
                is_player = "set_name" in taken and share_of_cards(self.cells[index]) < FIT_FOR_A_HEADING
                return "player" if "description" in taken or (is_player and "player" not in taken) else "description"
            case "number":
                return "own_number" if self._counts_up(index) and "own_number" not in taken else "card_number"
            case "date" | "when":
                return "sheet_sold_date" if about_the_sale or "purchase_date" in taken else "purchase_date"
            case "price" | "amount":
                if about_the_sale and "sheet_sold_price_cents" not in taken:
                    return "sheet_sold_price_cents"
                return "listed_price_cents" if cost_is_known else "cost_cents"
            case "where":
                return "sold_channel" if about_the_sale else "location"
            case "platform" | "channel" | "marketplace":
                return "sold_channel" if about_the_sale or first_sold is not None else "bought_from"
        if about_the_sale:
            return None  # the total, fees and shipping of a sale: we only keep what was left after them
        return {
            "total": "total_cost_cents",
            "total price": "total_cost_cents",
            "shipping": "purchase_shipping_cents",
            "shipping cost": "purchase_shipping_cents",
            "tax": "purchase_tax_cents",
            "sales tax": "purchase_tax_cents",
        }.get(self.plain[index], "purchase_fees_cents")

    def _take_similar_headings(self) -> None:
        """ "What I paid for it" has "paid" in it. The most words in common wins, and the cells must fit."""
        for index in self._open():
            words = self.plain[index].split()
            if self.plain[index] in UNCLEAR_HEADINGS or not self._could_be_a_field(words):
                continue
            allowed = SOLD_FIELDS if SOLD_WORDS & set(words) else LISTED_FIELDS if LISTED_WORDS & set(words) else None
            found = []
            for field in FIELDS:
                if (allowed and field.key not in allowed) or not self._fits(index, field.holds, FIT_FOR_A_HEADING):
                    continue
                shared = max((len(name.split()) for name in field.names if _is_part_of(name, words)), default=0)
                if shared and field.key not in self._taken():
                    found.append((shared, field))
            if found:
                field = max(found, key=lambda each: each[0])[1]
                self._claim(index, field.key, Sureness.GUESS, f"The heading sounds like {field.label}.")

    def _take_by_cells(self) -> None:
        self._take_by_look("ebay_item_id", EBAY_NUMBER.fullmatch, "The cells look like eBay item numbers.")
        self._take_by_look("grade", GRADED.fullmatch, 'The cells look like grades, such as "PSA 10".')
        self._take_by_look("sport", lambda text: text.casefold() in SPORTS, "The cells are sports.")
        day = "sheet_sold_date" if self.is_sold_sheet else "purchase_date"
        self._take_the_only(day, Holds.DATE, ("purchase_date", "sheet_sold_date"), "The only column with dates.")
        self._take_the_only("cost_cents", Holds.MONEY, COST_FIELDS, "The only column with prices.")
        self._take_the_only("notes", Holds.WORDS, ("notes",), "Text without a heading.", only_without_heading=True)

    def _take_card_titles(self) -> None:
        if "description" in self._taken():
            return
        shares = {index: share_of_cards(self.cells[index]) for index in self._open() if self._fits(index, Holds.WORDS)}
        best = max(shares, key=lambda index: shares[index], default=None)
        if best is not None and shares[best] >= FIT_FOR_A_HEADING and self._names_the_player(best):
            self._claim(best, "description", Sureness.GUESS, "The cells look like card titles.")

    def _names_the_player(self, index: int) -> bool:
        """ "2018 Topps Update" next to a column of players is a set, and not the whole title."""
        player = next((match.index for match in self.matches.values() if match.field == "player"), None)
        if player is None:
            return True
        rows = [row for row in self.table.rows[:CELLS_TO_JUDGE_BY] if text_of(row[player]) and text_of(row[index])]
        named = sum(text_of(row[player]).casefold() in text_of(row[index]).casefold() for row in rows)
        return named >= FIT_FOR_A_HEADING * len(rows)

    def _take_by_look(self, key: str, looks_right: Callable[[str], object], why: str) -> None:
        for index in self._open():
            if key not in self._taken() and self._share(index, looks_right) >= FIT_WITHOUT_ONE:
                self._claim(index, key, Sureness.GUESS, why)

    def _take_the_only(
        self, key: str, holds: Holds, instead: Sequence[str], why: str, only_without_heading: bool = False
    ) -> None:
        """Only when no column has that answer yet and just one could be it."""
        could_be = [
            index
            for index in self._open()
            if self.cells[index]
            and self._could_be_a_field(self.plain[index].split())
            and (not only_without_heading or NO_HEADING.fullmatch(self.table.headings[index]))
            and self._fits(index, holds, FIT_WITHOUT_ONE)
            and (holds != Holds.MONEY or not (self._counts_up(index) or self._share(index, YEAR.fullmatch) == 1))
        ]
        if len(could_be) == 1 and not self._taken() & set(instead):
            self._claim(could_be[0], key, Sureness.GUESS, why)

    # Helpers

    def _open(self) -> list[int]:
        return [index for index in range(len(self.plain)) if index not in self.matches]

    def _taken(self) -> set[str]:
        return {match.field for match in self.matches.values() if match.field and match.field != LEAVE_OUT}

    def _claim(self, index: int, key: str, sureness: Sureness, why: str) -> None:
        holder = next((match for match in self.matches.values() if match.field == key), None)
        if holder is None:
            self._set(index, key, sureness, why)
            return
        label = FIELD_BY_KEY[key].label
        self._leave(index, f'"{holder.heading}" is already {label}. This one stays on each card as an extra field.')
        self.warnings.append(
            f'"{holder.heading}" and "{self.table.headings[index]}" both look like {label}. "{holder.heading}" is used.'
        )

    def _leave(self, index: int, why: str) -> None:
        self._set(index, None, Sureness.NONE, why)

    def _set(self, index: int, key: str | None, sureness: Sureness, why: str, by_person: bool = False) -> None:
        samples = list(dict.fromkeys(text_of(cell)[:LONGEST_SAMPLE] for cell in self.cells[index]))[:SAMPLES_SHOWN]
        self.matches[index] = ColumnMatch(index, self.table.headings[index], key, sureness, why, samples, by_person)

    def _could_be_a_field(self, words: list[str]) -> bool:
        return not WORDS_WE_HAVE_NO_FIELD_FOR & set(words)

    def _counts_up(self, index: int) -> bool:
        """1, 2, 3: the sheet numbers its own rows."""
        texts = [text_of(cell) for cell in self.cells[index]]
        numbers = [int(text) for text in texts if text.isdecimal()]
        steps = [after - before for before, after in zip(numbers, numbers[1:], strict=False)]
        return len(numbers) == len(texts) and len(steps) > 1 and all(step == 1 for step in steps)

    def _share(self, index: int, looks_right: Callable[[str], object]) -> float:
        cells = self.cells[index]
        return sum(bool(looks_right(text_of(cell))) for cell in cells) / len(cells) if cells else 0.0

    def _fits(self, index: int, holds: Holds, needed: float = FIT_WITHOUT_ONE) -> bool:
        """An empty column fits every heading."""
        cells = self.cells[index]
        return not cells or sum(_holds(cell, holds) for cell in cells) / len(cells) >= needed


def _is_part_of(name: str, words: list[str]) -> bool:
    parts = name.split()
    return set(parts) <= set(words) and (len(parts) > 1 or len(name) >= SHORTEST_WORD_TO_GO_BY)


def _holds(cell: object, holds: Holds) -> bool:
    text = text_of(cell)
    match holds:
        case Holds.TEXT:
            return True
        case Holds.WORDS:
            return any(char.isalpha() for char in text) and not _reads(cell, holds=Holds.DATE)
        case Holds.YES_NO:
            return text.casefold() in YES_NO
        case Holds.EBAY_NUMBER:
            return bool(EBAY_NUMBER.fullmatch(text)) or "E+11" in text
        case Holds.CERT:
            return bool(CERT.fullmatch(text))
        case Holds.PRINT_RUN:
            return bool(PRINT_RUN.fullmatch(text)) or _reads(cell, holds=Holds.DATE)
        case Holds.DATE:
            is_count = text.isdigit() and int(text) not in EXCEL_DAYS
            return not is_count and _reads(cell, holds=Holds.DATE)
    return _reads(cell, holds=holds)


def _reads(cell: object, holds: Holds) -> bool:
    try:
        if holds == Holds.DATE:
            read_date(cell, day_first=False)
        elif holds == Holds.COUNT:
            read_count(cell)
        else:
            read_money(cell)
    except ValueError:
        return False
    return True


def settle_price_per_card(match: SheetMatch, table: Table) -> SheetMatch:
    """With a quantity, is "Price" for one card or for the row? The sheet's own total column answers that. Without one
    it is a guess, and the warning says what to change."""
    places = match.index_of
    if "group_count" not in places or "cost_cents" not in places or "cost_each_cents" in places:
        return match
    column = match.columns[places["cost_cents"]]
    settled_last_time = column.as_last_time and match.columns[places["group_count"]].as_last_time
    if column.chosen_by_person or settled_last_time:
        return match
    several = [row for row in table.rows if _several(row[places["group_count"]])]
    if not several:
        return match
    is_each = _total_says_each(several, places)
    if is_each is None:
        words = set(plain_heading(column.heading).split())
        is_each = not words & {"paid", "spent", "investment", "amount", "goods", "for"}
        reading = "for one card" if is_each else "for the whole row"
        other = FIELD_BY_KEY["cost_cents" if is_each else "cost_each_cents"].label
        match.warnings.append(
            f'"{column.heading}" is read as the price {reading}, also where there are several cards. If that is wrong, '
            f'set the column to "{other}".'
        )
        column = replace(column, sureness=Sureness.GUESS)
    columns = list(match.columns)
    columns[column.index] = replace(column, field="cost_each_cents") if is_each else column
    return replace(match, columns=columns)


def _several(cell: object) -> bool:
    try:
        return (read_count(cell) or 1) > 1
    except ValueError:
        return False


def _total_says_each(rows: Sequence[Row], places: Mapping[str, int]) -> bool | None:
    if "total_cost_cents" not in places:
        return None
    each = whole = 0
    for row in rows:
        try:
            price, total = read_money(row[places["cost_cents"]]), read_money(row[places["total_cost_cents"]])
            count = read_count(row[places["group_count"]]) or 1
        except ValueError:
            continue
        if price and total:
            each += price * count <= total
            whole += price * count > total
    return None if each == whole else each > whole
