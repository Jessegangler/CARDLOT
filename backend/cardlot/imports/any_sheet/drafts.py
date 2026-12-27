"""Turns each row into a card that is ready to add, or a problem in plain words. One bad row never stops the rest."""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from datetime import date

from ...card_games import game_named
from ...errors import ImportRefused
from ...models import Card, CardKind, CardStatus
from ...money import Cents, MoneyError, dollars, split_proportional
from ..card_title import (
    GRADE,
    GRADERS,
    OTHER_GRADER,
    PRINT_RUN,
    is_wrong_sport,
    read_card_title,
    sport_named,
    sport_of_team,
)
from .fields import COST_FIELDS, FIELD_BY_KEY, NAME_FIELDS, Holds, plain_heading
from .matching import CERT, EBAY_NUMBER, LEAVE_OUT, SheetMatch
from .statuses import is_a_place, read_channel, read_status, says_no, says_yes
from .tables import Row, Table
from .values import day_order, is_blank, read_count, read_date, read_money, text_of

TOTALS = re.compile(
    r"(?:grand |sub[ -]?)?(?:totals?|sum)(?: (?:cards?|cost|paid|spent|value|items?|inventory|profit|sold))?"
    r"\s*:?(?:\s*\d+)?",
    re.IGNORECASE,
)
# What the cells of the columns about grading and the print run say besides a grade or "12/99" (#483).
RAW = {"raw", "ungraded", "not graded", "no"}
GRADED = {"graded", "slabbed", "yes", "y", "true"}
NOT_NUMBERED = {"not numbered", "unnumbered", "no", "n", "false", "0"}
NUMBERED = {"numbered", "serial numbered", "yes", "y", "true"}
NOT_KNOWN = {"unknown", "not known", "not sure", "?"}
# A price paid that can't be read stops its row. In the others a slip only leaves that field blank.
PRICES_THAT_MATTER = {
    "cost_cents",
    "cost_each_cents",
    "total_cost_cents",
    "lot_price_cents",
    "purchase_shipping_cents",
    "purchase_tax_cents",
    "purchase_fees_cents",
    "sheet_sold_price_cents",
}
# "Total Singles": only in a row without a card, because a title can start with these words too.
TOTALS_OF_A_GROUP = re.compile(r"(?:grand |sub[ -]?)?totals?\b.*", re.IGNORECASE)
ROWS_NAMED_IN_A_WARNING = 5
LOTS_NAMED_IN_WARNINGS = 5
# A row with one cell, among rows with at least this many, is a section heading and not a card.
CELLS_OF_A_FULL_ROW = 3
# What a person hears when what they typed still can't be read. A price and a count have their own words.
STILL_WRONG = {
    "status": "is not a status we know. Try listed, sold or on hold.",
    "sold_channel": "is not a place of sale we know. Try eBay, Whatnot or card show.",
    "grade": "is not a grade from 1 to 10.",
    "ebay_item_id": "is not an eBay item number. It has 12 digits.",
    "cert_number": "is not a certificate number. It has 5 to 12 digits.",
    "graded_answer": "is not a yes or no.",
    "numbered_answer": "is not a yes or no.",
}
GRADE_FIELDS = ("grader", "grade", "cert_number")
# The headings that name a game, as ``plain_heading`` writes them, and what a column with the kind says (#436).
# The first word of each is what "Download everything" writes.
GAME_HEADINGS = {"game", "tcg", "tcg game", "card game", "trading card game"}
KINDS_BY_WORD = {
    CardKind.SPORTS: ("sports card", "sports", "sport", "sports cards"),
    CardKind.GAME: ("trading card game", "tcg", "ccg", "game", "game card"),
    CardKind.SEALED_BOX: ("sealed box", "box", "hobby box", "booster box", "sealed boxes"),
    CardKind.SEALED_PACK: ("sealed pack", "pack", "booster pack", "sealed packs"),
    CardKind.OTHER: ("other card", "non sport", "non-sport"),
}
# What a title is only read for on a sports card.
ONLY_IN_SPORTS_TITLES = ("player", "sport", "team", "insert_name", "is_rookie")
# What a person typed over the cells of one sheet: row -> column -> their words.
TypedCells = Mapping[int, Mapping[int, str]]


class WrongCell(ValueError):
    """Why a row can't become a card, and the fields where that can be put right."""

    def __init__(self, reason: str, *keys: str) -> None:
        super().__init__(reason)
        self.keys = keys


@dataclass
class CardDraft:
    sheet: str
    row: int
    details: dict[str, object]  # by the column of ``models.Card``
    own_number: str = ""
    bought_from: str = ""
    extras: dict[str, str] = field(default_factory=dict)  # their heading -> their words
    lot_price_cents: Cents | None = None
    price_is_share_of_lot: bool = False
    has_price: bool = True

    @property
    def cards(self) -> int:
        return int(self.details["group_count"])

    @property
    def is_sold(self) -> bool:
        return self.details["status"] == CardStatus.SOLD


@dataclass(frozen=True)
class ProblemRow:
    sheet: str
    row: int
    reason: str
    values: dict[str, str]  # the whole row, to fix it on the screen
    columns: list[int]  # the ones to put right


@dataclass
class SheetCards:
    cards: list[CardDraft] = field(default_factory=list)
    problems: list[ProblemRow] = field(default_factory=list)
    left_blank: list[ProblemRow] = field(default_factory=list)  # cards that come in without what a cell says
    warnings: list[str] = field(default_factory=list)
    rows_skipped: list[int] = field(default_factory=list)  # totals, and notes under the table
    asks_day_first: bool = False  # nothing in the sheet settles whether 3/4/2026 is March 4 or April 3


def read_cards(
    sheet: str,
    table: Table,
    match: SheetMatch,
    is_sold_sheet: bool,
    day_first: bool | None = None,
    typed: TypedCells | None = None,
) -> SheetCards:
    """``day_first`` is a person's answer to which number of 3/4/2026 is the day."""
    return _SheetReader(sheet, table, match, is_sold_sheet, day_first, typed or {}).read()


def fill_in_from_title(draft: CardDraft) -> None:
    """What the title says, where the row has no column for it. A row that says it isn't graded or numbered keeps that,
    and one with a grade or a print run surely is."""
    details = draft.details
    facts = vars(read_card_title(str(details["description"])))
    said = {key: value for key, value in facts.items() if value}
    if details.get("kind", CardKind.SPORTS) != CardKind.SPORTS:
        for key in ONLY_IN_SPORTS_TITLES:
            said.pop(key, None)
    if any(details.get(key) and details[key] != said.get(key) for key in ("grader", "grade")):
        said.pop("grader", None)  # their grade is another one than the title's: don't mix the two
        said.pop("grade", None)
    if details.get("graded_answer") == "No":
        said.pop("grader", None)
        said.pop("grade", None)
    if details.get("numbered_answer") == "No":
        said.pop("print_run", None)
    if is_wrong_sport(*(str(details.get(key) or said.get(key, "")) for key in ("sport", "team"))):
        said.pop("sport", None)  # the title doesn't go with the sheet's sport or team: the sheet's stay as they are
        said.pop("team", None)
    for key, value in said.items():
        details[key] = details.get(key) or value
    has_grade = any(details.get(key) for key in GRADE_FIELDS)
    if has_grade and not details.get("graded_answer") and not details.get("condition"):
        details["graded_answer"] = "Yes"
    if details.get("print_run"):
        details["numbered_answer"] = "Yes"


class _SheetReader:
    def __init__(
        self,
        sheet: str,
        table: Table,
        match: SheetMatch,
        is_sold_sheet: bool,
        day_first: bool | None,
        typed: TypedCells,
    ) -> None:
        self.sheet = sheet
        self.table = table
        self.places = match.index_of
        self.extra_columns = [column.index for column in match.columns if column.field is None]
        self.left_out = {column.index for column in match.columns if column.field == LEAVE_OUT}
        self.every_row_is = match.export.status if match.export else None
        if is_sold_sheet:
            self.every_row_is = CardStatus.SOLD
        self.result = SheetCards()
        self.lots_split: list[str] = []
        self.rejected: dict[int, WrongCell] = {}  # row -> why, found out after the row was read
        # What was left blank, and in which rows, for one warning each.
        self.slips: dict[str, list[int]] = defaultdict(list)
        self.blank_cells: dict[int, dict[str, str]] = defaultdict(dict)  # row -> field -> what is wrong with it
        self.day_first = self._day_first(day_first)
        self.minus_means_paid = {key for key in PRICES_THAT_MATTER & set(self.places) if self._always_minus(key)}
        # Only now: how the sheet writes its dates and prices is for the sheet itself to say.
        self.typed = typed
        self.table = self._with_typed_cells(table)

    def read(self) -> SheetCards:
        self._fill_in_lot_names()
        full_rows = sum(len(row.filled) >= CELLS_OF_A_FULL_ROW for row in self.table.rows) * 2 > len(self.table.rows)
        notes = self._notes_at_the_bottom()
        for place, row in enumerate(self.table.rows):
            if row.number in notes or self._is_totals(row, is_last=place == len(self.table.rows) - 1):
                self.result.rows_skipped.append(row.number)
                continue
            try:
                if full_rows and len(row.filled) == 1:
                    raise WrongCell(
                        "Only one cell is filled in. Is it a heading, or a card with its details missing?",
                        *NAME_FIELDS,
                        *COST_FIELDS,
                    )
                self.result.cards.append(self._card(row))
            except ValueError as reason:
                self._problem(row, reason)
        self._share_lot_prices()
        self._take_out_rejected()
        self._warn()
        return self.result

    # One row

    def _card(self, row: Row) -> CardDraft:
        draft = CardDraft(self.sheet, row.number, details={})
        for index in self.extra_columns:
            if not is_blank(row[index]):
                draft.extras[self.table.headings[index]] = text_of(row[index])
        count = self._count(row)
        details = draft.details
        for key in self.places:
            holds = FIELD_BY_KEY[key].holds
            if holds in (Holds.MONEY, Holds.COUNT, Holds.YES_NO) or key in ("status", "sold_channel"):
                continue
            details[key] = self._date(draft, row, key) if holds == Holds.DATE else self._text(draft, row, key)
        draft.own_number = str(details.pop("own_number", ""))
        draft.bought_from = str(details.pop("bought_from", ""))
        not_graded = self._read_graded(draft, row)
        not_numbered = self._read_numbered(draft, row)
        details["description"] = details.get("description") or _title_from(details)
        if not details["description"]:
            raise WrongCell("This row has no card title or player.", *NAME_FIELDS)
        self._check_title(draft, row, not_graded, not_numbered)
        self._read_kind(draft, row)
        self._read_sport(draft, row)
        for key in ("listed_price_cents", "sheet_sold_price_cents", "sheet_sold_net_cents"):
            if key in self.places:
                details[key] = self._money(draft, row, key)
        details["group_count"] = count
        self._read_cost(draft, row, count)
        self._read_status(draft, row)
        return draft

    def _count(self, row: Row) -> int:
        try:
            count = read_count(self._cell(row, "group_count"))
        except ValueError:
            raise WrongCell(f"{self._quoted(row, 'group_count')} is not a number of cards.", "group_count") from None
        if count == 0:
            raise WrongCell("The number of cards is 0.", "group_count")
        return count or 1

    def _read_cost(self, draft: CardDraft, row: Row, count: int) -> None:
        """The price goes to the card's cost, and what was paid on top of it to its fees, as our own sheet does."""
        paid = {key: self._paid(draft, row, key) for key in PRICES_THAT_MATTER - {"sheet_sold_price_cents"}}
        price, each, total = paid["cost_cents"], paid["cost_each_cents"], paid["total_cost_cents"]
        if price is None and each is not None:
            price = each * count
        on_top = [paid[f"purchase_{kind}_cents"] for kind in ("shipping", "tax", "fees")]
        fees = sum(amount or 0 for amount in on_top) if any(amount is not None for amount in on_top) else None
        if price is None and total is not None:
            price = total - (fees or 0)
            if price < 0:
                on_top_of = ("purchase_shipping_cents", "purchase_tax_cents", "purchase_fees_cents")
                raise WrongCell("The shipping and fees are more than the total paid.", "total_cost_cents", *on_top_of)
        elif total is not None and price is not None:
            if total >= price:
                fees = total - price
            else:
                self._slip(row, "the total paid is lower than the price, so the price is used")
        draft.lot_price_cents = paid["lot_price_cents"]
        draft.has_price = price is not None
        draft.details["cost_cents"] = price or 0
        draft.details["purchase_fees_cents"] = fees

    def _paid(self, draft: CardDraft, row: Row, key: str) -> Cents | None:
        amount = self._money(draft, row, key)
        if amount is None or amount >= 0:
            return amount
        if key in self.minus_means_paid:
            return -amount
        raise WrongCell(f"{self._quoted(row, key)} is below zero.", key)

    def _read_status(self, draft: CardDraft, row: Row) -> None:
        details = draft.details
        words = text_of(self._cell(row, "status")) if not is_blank(self._cell(row, "status")) else ""
        status = read_status(words)
        if words and status is None:
            self._keep(draft, row, "status", "a status we don't know, kept as an extra field")
        if status == CardStatus.WITH_SELLER:
            self._keep(draft, row, "status")  # it may say who has it
        if words and is_a_place(words) and not details.get("location"):
            details["location"] = words
        where = text_of(self._cell(row, "sold_channel"))
        channel = read_channel(where) or (read_channel(words) if status == CardStatus.SOLD else None)
        if where and channel is None:
            self._keep(draft, row, "sold_channel", "a place of sale we don't know, kept as an extra field")
        was_sold = bool(details.get("sheet_sold_date") or details.get("sheet_sold_price_cents"))
        if status in (CardStatus.HOLD, CardStatus.LISTED) and was_sold:
            if self._is_typed(row, "status"):
                sale = ("sheet_sold_date", "sheet_sold_price_cents")
                raise WrongCell(
                    "It has a sale, so it can't still be here. Type sold, or clear the sale.", "status", *sale
                )
            self._slip(row, "it has a sale but its status says it is still here. It is counted as sold")
            status = None
        if status is None:
            if was_sold or self.every_row_is == CardStatus.SOLD or says_yes(text_of(self._cell(row, "is_sold"))):
                status = CardStatus.SOLD
            elif details.get("listed_date") or says_yes(text_of(self._cell(row, "is_listed"))):
                status = CardStatus.LISTED
            else:
                status = self.every_row_is or CardStatus.HOLD
        details["status"] = status
        details["sold_channel"] = channel if status == CardStatus.SOLD else None

    def _read_graded(self, draft: CardDraft, row: Row) -> str:
        """The grade, and whether the sheet says the card is graded. Returns the column that says it isn't, or ""."""
        details = draft.details
        said = self._yes_or_no(draft, row, "graded_answer", GRADED, RAW, GRADE)
        for key in ("grade", "grader", "condition"):
            words = str(details.get(key, "")).casefold()
            if words in RAW or words in GRADED:
                said[key] = "No" if words in RAW else "Yes"
                details[key] = ""
        self._read_grade(draft, row)
        if len(set(said.values())) > 1:
            raise WrongCell("One cell says it is graded, and another says it isn't.", *said)
        details["graded_answer"] = next(iter(said.values()), "")
        grading = " ".join(str(details[key]) for key in GRADE_FIELDS if details.get(key))
        if details["graded_answer"] == "No" and grading:
            raise WrongCell(
                f"It says it isn't graded, but it also has {grading}.", *{**said, **dict.fromkeys(GRADE_FIELDS)}
            )
        if details["graded_answer"] == "Yes" and details.get("condition"):
            self._keep(draft, row, "condition", "a condition for a card that is graded, kept as an extra field")
            details["condition"] = ""
        return next(iter(said)) if details["graded_answer"] == "No" else ""

    def _read_numbered(self, draft: CardDraft, row: Row) -> str:
        """Whether the sheet says the card is numbered. Returns the column that says it isn't, or ""."""
        details = draft.details
        said = self._yes_or_no(draft, row, "numbered_answer", NUMBERED, NOT_NUMBERED, PRINT_RUN)
        words = str(details.get("print_run", "")).casefold()
        if words in NOT_NUMBERED or words in NUMBERED:
            said["print_run"] = "No" if words in NOT_NUMBERED else "Yes"
            details["print_run"] = ""
        if len(set(said.values())) > 1:
            raise WrongCell("One cell says it is numbered, and another says it isn't.", *said)
        details["numbered_answer"] = next(iter(said.values()), "")
        if details["numbered_answer"] != "No":
            return ""
        if details.get("print_run"):
            reason = f"It says it isn't numbered, but it also has {details['print_run']}."
            raise WrongCell(reason, "numbered_answer", "print_run")
        return next(iter(said))

    def _yes_or_no(
        self, draft: CardDraft, row: Row, key: str, yes: set[str], no: set[str], detail: re.Pattern[str]
    ) -> dict[str, str]:
        """What the yes or no column says, under its key. Someone may type the grade or the print run there instead."""
        cell = self._cell(row, key)
        words = "" if is_blank(cell) else text_of(cell)
        if not words or words.casefold() in NOT_KNOWN:
            return {}
        if words.casefold() in no or says_no(words):
            return {key: "No"}
        if words.casefold() in yes or says_yes(words):
            return {key: "Yes"}
        details = draft.details
        detail_key = "grade" if key == "graded_answer" else "print_run"
        if detail.fullmatch(words) and not isinstance(cell, date) and not details.get(detail_key):
            details[detail_key] = words
            return {key: "Yes"}
        self._keep(draft, row, key, "a word that isn't yes or no, kept as an extra field")
        return {}

    def _check_title(self, draft: CardDraft, row: Row, not_graded: str, not_numbered: str) -> None:
        """The sheet's own "No" wins from the title, but a person hears about it. Typed here, it is their answer."""
        title = str(draft.details["description"])
        if not (not_graded and GRADE.search(title)) and not (not_numbered and "/" in title):
            return
        facts = read_card_title(title)
        for key, said, wrong in (
            (not_graded, f"{facts.grader} {facts.grade}".strip(), "it isn't graded"),
            (not_numbered, facts.print_run, "it isn't numbered"),
        ):
            if key and said and not self._is_typed(row, key):
                what = f"the title says {said}, but the sheet says {wrong}. The sheet is used"
                self._slip(row, what)
                self.blank_cells[row.number][key] = what[0].upper() + what[1:]

    def _read_kind(self, draft: CardDraft, row: Row) -> None:
        """A known game, in a column for games or in the one for sports, makes it a card of that game (#436). Their
        own cell stays on the card. Without either, a card is a sports card."""
        details = draft.details
        words = str(details.pop("kind", "") or "").casefold()
        kind = next((kind for kind, names in KINDS_BY_WORD.items() if words in names), None)
        if words and kind is None:
            self._keep(draft, row, "kind")
        in_extras = [words for heading, words in draft.extras.items() if plain_heading(heading) in GAME_HEADINGS]
        game = next(filter(None, map(game_named, [str(details.get("sport") or ""), *in_extras])), "")
        if game:
            details["sport"] = game
        if kind or game:
            details["kind"] = (kind or CardKind.GAME).value

    def _read_sport(self, draft: CardDraft, row: Row) -> None:
        """A league becomes its sport, and a known team fills in a missing one (#484). What doesn't fit together comes
        in as the sheet has it, and a person hears about it. Typed here, it is their answer."""
        details = draft.details
        if details.get("kind") == CardKind.GAME:
            return
        words, team = str(details.get("sport") or ""), str(details.get("team") or "")
        sport = sport_named(words)
        if sport:
            if sport.casefold() != words.casefold():
                self._keep(draft, row, "sport")
            details["sport"] = sport
        if not team or self._is_typed(row, "sport") or self._is_typed(row, "team"):
            return
        if words and not sport:
            wrong = "it has a team, but its sport isn't one we know. Pick the sport on the card"
        elif sport:
            wrong = "the team belongs to another sport. Both are kept" if is_wrong_sport(sport, team) else ""
        else:
            details["sport"] = sport_of_team(team) or read_card_title(str(details["description"])).sport
            wrong = "" if details["sport"] else "it has a team but no sport. Pick the sport on the card"
        if wrong:
            self._slip(row, wrong)
            self.blank_cells[row.number] |= dict.fromkeys(("sport", "team"), wrong[0].upper() + wrong[1:])

    def _read_grade(self, draft: CardDraft, row: Row) -> None:
        """ "PSA 10" in one column is a company and a grade. In a Condition column it is a grade too."""
        details = draft.details
        for key in ("grade", "grader", "condition"):
            found = GRADE.search(str(details.get(key, "")))
            if found:
                company, other = found.group(1).upper(), str(details.get("grader", "")).upper()
                if other in GRADERS and GRADERS[other] != GRADERS.get(company, OTHER_GRADER):
                    raise WrongCell(f"One cell says {found.group(1)}, and another says {other}.", key, "grader")
                details["grader"] = GRADERS.get(found.group(1).upper(), OTHER_GRADER)
                details["grade"] = found.group(2)
                if key == "condition":
                    details["condition"] = ""
                return
        grader, grade = str(details.get("grader", "")), str(details.get("grade", ""))
        if grader:
            known = GRADERS.get(grader.upper(), OTHER_GRADER)
            if known == OTHER_GRADER:
                self._keep(draft, row, "grader")
            details["grader"] = known
        number = re.search(r"(?<![\d.])(10|[1-9](?:\.5)?)(?:\.0)?(?![\d.])", grade)
        if number:
            details["grade"] = number.group(1)
        elif grade:
            details["grade"] = ""
            self._keep(draft, row, "grade", "a grade that isn't 1 to 10, kept as an extra field")

    # One cell

    def _cell(self, row: Row, key: str) -> object:
        return row[self.places[key]] if key in self.places else None

    def _quoted(self, row: Row, key: str) -> str:
        return f'"{text_of(self._cell(row, key))}" in the column "{self.table.headings[self.places[key]]}"'

    def _money(self, draft: CardDraft, row: Row, key: str) -> Cents | None:
        try:
            return read_money(self._cell(row, key))
        except MoneyError:
            if key in PRICES_THAT_MATTER:
                raise WrongCell(f"{self._quoted(row, key)} is not a price.", key) from None
            self._keep(draft, row, key, "a price that can't be read, left blank")
            return None

    def _date(self, draft: CardDraft, row: Row, key: str) -> object:
        try:
            return read_date(self._cell(row, key), self.day_first)
        except ValueError:
            self._keep(draft, row, key, "a date that can't be read, left blank")
            return None

    def _text(self, draft: CardDraft, row: Row, key: str) -> str:
        cell = self._cell(row, key)
        text = "" if is_blank(cell) else text_of(cell)
        wrong_shape = {"ebay_item_id": EBAY_NUMBER, "cert_number": CERT}.get(key)
        if text and wrong_shape and not wrong_shape.fullmatch(text):
            self._keep(draft, row, key, "a number that Excel cut short or that has a typo, left blank")
            return ""
        if key in ("card_number", "print_run", "grade") and isinstance(cell, date):
            self._keep(draft, row, key, "Excel turned it into a date, so it was left blank")
            return ""
        column = Card.__table__.columns.get(key)
        if column is not None and len(text) > column.type.length:
            self._keep(draft, row, key, "longer than fits, so the whole text is kept as an extra field")
            return text[: column.type.length] if key in ("description", "notes") else ""
        return text

    def _keep(self, draft: CardDraft, row: Row, key: str, slip: str = "") -> None:
        """Nothing is lost: what the field can't hold stays on the card in their words."""
        if slip and self._is_typed(row, key):
            raise WrongCell(f"{self._quoted(row, key)} {_still_wrong(key)}", key)
        heading = self.table.headings[self.places[key]]
        draft.extras[heading] = text_of(self._cell(row, key))
        if slip:
            what = f'"{heading}" has {slip}' if slip.startswith("a ") else f'"{heading}": {slip}'
            self._slip(row, what)
            self.blank_cells[row.number][key] = what

    # What a person typed

    def _with_typed_cells(self, table: Table) -> Table:
        missing = set(self.typed) - {row.number for row in table.rows}
        if missing:
            raise ImportRefused(f'There is no row {min(missing)} on "{self.sheet}".')
        rows = [
            self._with_typed(row, self.typed[row.number]) if row.number in self.typed else row for row in table.rows
        ]
        return replace(table, rows=rows)

    def _with_typed(self, row: Row, words: Mapping[int, str]) -> Row:
        cells = [*row.cells, *[None] * (len(self.table.headings) - len(row.cells))]
        for column, text in words.items():
            if not 0 <= column < len(self.table.headings):
                raise ImportRefused(f'There is no column {column + 1} on "{self.sheet}".')
            cells[column] = text
        return Row(row.number, cells)

    def _is_typed(self, row: Row, key: str) -> bool:
        return self.places.get(key) in self.typed.get(row.number, {})

    # The whole sheet

    def _is_totals(self, row: Row, is_last: bool) -> bool:
        if row.number in self.typed:
            return False  # a person says it is a card
        words = [cell for cell in row.cells if isinstance(cell, str) and any(char.isalpha() for char in cell)]
        if any(TOTALS.fullmatch(word.strip()) for word in words[:1]):
            return True
        has_name = any(not is_blank(self._cell(row, key)) for key in NAME_FIELDS)
        if not has_name and any(TOTALS_OF_A_GROUP.fullmatch(word.strip()) for word in words[:1]):
            return True
        if is_last and len(words) == 1 and self._counts_the_rows_above(row):
            return True  # "All cards 10,295"
        # The last row has only numbers, and no card: totals without the word.
        return is_last and not words and not has_name and len(self.table.rows) > 1

    def _counts_the_rows_above(self, row: Row) -> bool:
        if "group_count" not in self.places:
            return False
        above = [other for other in self.table.rows if other is not row and not self._is_totals(other, is_last=False)]
        try:
            counts = [read_count(self._cell(other, "group_count")) or 1 for other in above]
            return len(above) > 2 and read_count(self._cell(row, "group_count")) == sum(counts)
        except ValueError:
            return False

    def _notes_at_the_bottom(self) -> set[int]:
        """Lines such as "12 record(s) downloaded": one cell, and not where the card's name goes."""
        notes = set()
        for row in reversed(self.table.rows):
            if (
                row.number in self.typed
                or len(row.filled) != 1
                or any(not is_blank(self._cell(row, key)) for key in NAME_FIELDS)
            ):
                break
            notes.add(row.number)
        return notes

    def _problem(self, row: Row, reason: ValueError) -> None:
        keys = reason.keys if isinstance(reason, WrongCell) else ()
        self.result.problems.append(self._to_look_at(row, str(reason), keys))

    def _to_look_at(self, row: Row, reason: str, keys: Iterable[str]) -> ProblemRow:
        values = {self.table.headings[i]: text_of(row[i]) for i in row.filled if i not in self.left_out}
        return ProblemRow(
            self.sheet, row.number, reason, values, [self.places[key] for key in keys if key in self.places]
        )

    def _always_minus(self, key: str) -> bool:
        """Some sheets write money that went out as (12.00) in every row."""
        amounts = []
        for cell in self.table.column(self.places[key]):
            try:
                amounts.append(read_money(cell) or 0)
            except MoneyError:
                continue
        return any(amounts) and all(amount <= 0 for amount in amounts)

    def _day_first(self, chosen: bool | None) -> bool:
        """Every date column of a sheet is written the same way, so a clear one settles the others."""
        if chosen is not None:
            return chosen
        columns = {key: place for key, place in self.places.items() if FIELD_BY_KEY[key].holds == Holds.DATE}
        shown = {key: day_order(self.table.column(place)) for key, place in columns.items()}
        clear = set().union(*shown.values()) - {"unclear"}
        if len(clear) == 1:
            return clear == {"day"}
        if clear or {"unclear"} in shown.values():
            headings = ", ".join(f'"{self.table.headings[columns[key]]}"' for key, order in shown.items() if order)
            self.result.asks_day_first = True
            reason = "mix two styles" if clear else "don't show which number is the day"
            self.result.warnings.append(
                f"The dates in {headings} {reason}. 3/4/2026 is read as March 4. If it is April 3, say so."
            )
        return False

    def _fill_in_lot_names(self) -> None:
        """A lot's name and price on its first card, and blanks under it, as merged cells come in."""
        if "lot" not in self.places or "lot_price_cents" not in self.places:
            return
        names = [text_of(cell).casefold() for cell in self.table.column(self.places["lot"])]
        if len(set(names)) < len(names) or len(names) == len(self.table.rows):
            return
        lot, filled = None, 0
        for place, row in enumerate(self.table.rows):
            if not is_blank(self._cell(row, "lot")):
                lot = None if is_blank(self._cell(row, "lot_price_cents")) else self._cell(row, "lot")
            elif lot is not None and self._continues_a_lot(row, is_last=place == len(self.table.rows) - 1):
                cells = [*row.cells, *[None] * (len(self.table.headings) - len(row.cells))]
                cells[self.places["lot"]] = lot
                self.table.rows[place] = Row(row.number, cells)
                filled += 1
        if filled:
            self.result.warnings.append(f"{filled} rows without a lot name are read as part of the lot above them.")

    def _continues_a_lot(self, row: Row, is_last: bool) -> bool:
        prices = ("lot_price_cents", "cost_cents", "cost_each_cents", "total_cost_cents")
        return all(is_blank(self._cell(row, key)) for key in prices) and not self._is_totals(row, is_last)

    def _share_lot_prices(self) -> None:
        """One price for a whole lot is shared evenly over its cards that have no price of their own. The odd cents go
        to the row with the most cards, and the first of those (``split_proportional``)."""
        lots: dict[str, list[CardDraft]] = defaultdict(list)
        for draft in self.result.cards:
            lots[str(draft.details.get("lot", "")).casefold()].append(draft)
        for name, drafts in lots.items():
            prices = {draft.lot_price_cents for draft in drafts if draft.lot_price_cents is not None}
            if not prices:
                continue
            without_price = [draft for draft in drafts if not draft.has_price]
            if not name:
                for draft in without_price:
                    if draft.lot_price_cents is not None and draft.cards > 1:
                        draft.details["cost_cents"], draft.has_price = draft.lot_price_cents, True  # the row is the lot
                    elif draft.lot_price_cents is not None:
                        self._reject(draft, "It has a price for a whole lot, but no lot name.", "lot", *COST_FIELDS)
            elif len(prices) > 1:
                for draft in drafts:
                    reason = f"Its lot has more than one price: {_listed(prices)}."
                    self._reject(draft, reason, "lot_price_cents", "lot")
            elif without_price:
                self._share(prices.pop(), drafts, without_price)

    def _share(self, lot_price: Cents, drafts: list[CardDraft], without_price: list[CardDraft]) -> None:
        lot = drafts[0].details["lot"]
        left = lot_price - sum(int(draft.details["cost_cents"]) for draft in drafts if draft.has_price)
        if left < 0:
            for draft in without_price:
                reason = "The other cards of its lot already cost more than the whole lot."
                self._reject(draft, reason, "lot_price_cents", "cost_cents", "cost_each_cents")
            return
        shares = split_proportional(left, [draft.cards for draft in without_price])
        for draft, share in zip(without_price, shares, strict=True):
            draft.details["cost_cents"] = share
            draft.has_price = draft.price_is_share_of_lot = True
        cards = sum(draft.cards for draft in without_price)
        if cards > 1:
            self.lots_split.append(f'{dollars(left)} for the lot "{lot}" was split evenly over its {cards} cards.')

    def _take_out_rejected(self) -> None:
        self.result.cards = [draft for draft in self.result.cards if draft.row not in self.rejected]
        for row in self.table.rows:
            if row.number in self.rejected:
                self._problem(row, self.rejected[row.number])

    def _reject(self, draft: CardDraft, reason: str, *keys: str) -> None:
        self.rejected[draft.row] = WrongCell(reason, *keys)

    def _slip(self, row: Row, what: str) -> None:
        self.slips[what].append(row.number)

    def _warn(self) -> None:
        shown = self.lots_split[:LOTS_NAMED_IN_WARNINGS]
        if len(self.lots_split) > len(shown):
            shown.append(f"{len(self.lots_split) - len(shown)} more lots were split evenly over their cards.")
        self.result.warnings.extend(shown)
        ready = {draft.row for draft in self.result.cards}
        for what, numbers in self.slips.items():
            rows = [number for number in numbers if number in ready]
            if rows:
                self.result.warnings.append(f"{_rows(rows)}: {what}.")
        self.result.left_blank = [
            self._to_look_at(row, f"{'. '.join(dict.fromkeys(wrong.values()))}.", wrong)
            for row in self.table.rows
            if row.number in ready and (wrong := self.blank_cells.get(row.number))
        ]
        without_price = [draft.row for draft in self.result.cards if not draft.has_price]
        if without_price:
            self.result.warnings.append(f"{_rows(without_price)}: no price paid, so it counts as $0.")
        self.result.problems.sort(key=lambda problem: problem.row)


def _rows(numbers: list[int]) -> str:
    shown = ", ".join(map(str, numbers[:ROWS_NAMED_IN_A_WARNING]))
    more = len(numbers) - ROWS_NAMED_IN_A_WARNING
    return f"Row{'s' if len(numbers) > 1 else ''} {shown}{f' and {more} more' if more > 0 else ''}"


def _still_wrong(key: str) -> str:
    holds = FIELD_BY_KEY[key].holds
    if holds == Holds.DATE:
        return "is not a date. Write it like 3/25/2026."
    return STILL_WRONG.get(key, "is not a price." if holds == Holds.MONEY else "does not fit here.")


def _listed(amounts: set[Cents]) -> str:
    return " and ".join(dollars(amount) for amount in sorted(amounts))


def _title_from(details: dict[str, object]) -> str:
    """ "2020 Panini Prizm - Justin Herbert #325 Silver", the way our titles are written."""
    said = {key: str(details.get(key) or "") for key in ("year", "manufacturer", "set_name", "insert_name", "player")}
    if not said["player"]:
        return ""
    maker = "" if said["manufacturer"].casefold() in said["set_name"].casefold() else said["manufacturer"]
    year = "" if said["year"] and said["year"] in said["set_name"] else said["year"]
    release = " ".join(filter(None, (year, maker, said["set_name"])))
    number = str(details.get("card_number") or "").lstrip("#")
    card = " ".join(
        filter(
            None, (said["insert_name"], said["player"], number and f"#{number}", str(details.get("variation") or ""))
        )
    )
    return f"{release} - {card}" if release else card
