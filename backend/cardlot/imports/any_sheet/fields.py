"""The CARDLOT fields a column can be, and the headings people give them: data/inventory_columns.csv.

A key is the column of ``models.Card`` where there is one. The rest are read to work a card out
(``cost_each_cents``), or wait for a place of their own (``own_number``, ``bought_from``).
"""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from enum import StrEnum
from importlib import resources


class Holds(StrEnum):
    """What the cells of a field look like. A heading only counts when the cells under it fit."""

    TEXT = "text"
    WORDS = "words"  # not just numbers
    DATE = "date"
    MONEY = "money"
    COUNT = "count"
    YES_NO = "yes_no"
    EBAY_NUMBER = "ebay_number"
    CERT = "cert"
    PRINT_RUN = "print_run"


@dataclass(frozen=True)
class Field:
    key: str
    label: str
    holds: Holds
    # As ``plain_heading`` writes them, the likeliest first.
    names: tuple[str, ...]


def _read_fields() -> tuple[Field, ...]:
    text = resources.files("cardlot.data").joinpath("inventory_columns.csv").read_text(encoding="utf-8")
    return tuple(
        Field(row["key"], row["label"], Holds(row["holds"]), tuple(row["names"].split("; ")))
        for row in csv.DictReader(text.splitlines())
    )


FIELDS = _read_fields()
FIELD_BY_KEY = {field.key: field for field in FIELDS}

NAME_FIELDS = ("description", "player")
SOLD_FIELDS = ("sheet_sold_date", "sheet_sold_price_cents", "sheet_sold_net_cents", "sold_channel", "is_sold")
LISTED_FIELDS = ("listed_date", "listed_price_cents", "is_listed", "ebay_item_id")
COST_FIELDS = ("cost_cents", "cost_each_cents", "total_cost_cents", "lot_price_cents")

# These mean something else in every sheet: matching.py looks at the other columns first.
UNCLEAR_HEADINGS = {
    "name",
    "date",
    "when",
    "price",
    "amount",
    "total",
    "total price",
    "fees",
    "fee",
    "shipping",
    "tax",
    "sales tax",
    "shipping cost",
    "platform",
    "channel",
    "marketplace",
    "number",
    "where",
}
# Never a price paid or asked. They stay on the card as extra fields, under their own names.
WORDS_WE_HAVE_NO_FIELD_FOR = {
    *("value", "profit", "roi", "margin", "market", "comp", "comps", "gain", "loss", "worth", "estimate", "estimated"),
    *("selling", "payment", "paypal", "tracking", "balance", "minimum", "lowest", "target", "email", "phone"),
    *("who", "whose", "jersey", "age", "rating", "population", "pop", "rank"),
}

ABBREVIATIONS = {
    "no": "number",
    "num": "number",
    "nbr": "number",
    "nr": "number",
    "qty": "quantity",
    "amt": "amount",
    "ea": "each",
    "ship": "shipping",
    "shpg": "shipping",
    "s": "",  # "player's"
    "usd": "",
    "the": "",
    "my": "",
    "i": "",
}


def plain_heading(value: object) -> str:
    """ "Card #:" and "CARD_NO." are both "card number"."""
    text = str(value if value is not None else "").casefold().replace("#", " number ").replace("&", " and ")
    words = [ABBREVIATIONS.get(word, word) for word in re.sub(r"[\W_]+", " ", text).split()]
    kept = [word for word in words if word]
    return " ".join(word for place, word in enumerate(kept) if place == 0 or word != kept[place - 1])


def fields_named(plain: str) -> list[Field]:
    """Every field that goes by this heading, the one that has it highest in its list first."""
    return sorted((field for field in FIELDS if plain in field.names), key=lambda field: field.names.index(plain))


ALL_NAMES = {name for field in FIELDS for name in field.names} | UNCLEAR_HEADINGS
