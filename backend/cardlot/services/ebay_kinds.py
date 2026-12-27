"""Where eBay puts each kind of item, and what it calls the details there (#436).

The category numbers are eBay's own: the singles from "Condition descriptor IDs for trading cards"
(developer.ebay.com), the sealed ones from the addresses of its category pages. Which details are required is never
kept here: eBay is asked, once a day for each category.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from ..card_games import game_named
from ..ebay import SPORTS_CARD_SINGLES_CATEGORY
from ..imports.card_title import SPORTS
from ..models import Card, CardKind

SPORTS_NAMES = frozenset(sport.casefold() for sport in SPORTS)
# Our names that eBay calls something else. "" is left out: eBay has no single name for it.
EBAY_SPORTS = {"Racing": "Auto Racing", "Boxing / MMA": "", "Multi-sport": ""}
EBAY_GAMES = {"Pokémon": "Pokémon TCG"}


@dataclass(frozen=True)
class Box:
    """The box on Card details where one of eBay's details is filled in."""

    field: str  # as the card keeps it
    label: str


@dataclass(frozen=True)
class EbayCategory:
    id: str
    name: str  # for a person to read, before anything is sent
    boxes: dict[str, Box]  # by eBay's name for the detail
    fixed: dict[str, str]  # the same for every item in it


YEAR, MANUFACTURER, SET = Box("year", "Year"), Box("manufacturer", "Manufacturer"), Box("set_name", "Set")
NUMBER, VARIATION = Box("card_number", "Card number"), Box("variation", "Variation / parallel")
CHARACTER, LANGUAGE = Box("player", "Character"), Box("language", "Language")
MADE = {"Year Manufactured": YEAR, "Manufacturer": MANUFACTURER, "Set": SET}
SPORT_OR_GAME = Box("sport", "Sport or game")

SPORTS_SINGLES = EbayCategory(
    SPORTS_CARD_SINGLES_CATEGORY,
    "Sports trading card singles",
    {
        "Sport": Box("sport", "Sport"),
        "Player/Athlete": Box("player", "Player"),
        "Team": Box("team", "Team"),
        **MADE,
        "Insert Set": Box("insert_name", "Insert name"),
        "Parallel/Variety": VARIATION,
        "Card Number": NUMBER,
    },
    {},
)
GAME_SINGLES = EbayCategory(
    "183454",
    "Card game singles",
    {
        "Game": Box("sport", "Game"),
        "Character": CHARACTER,
        "Card Name": CHARACTER,
        **MADE,
        "Card Number": NUMBER,
        "Language": LANGUAGE,
    },
    {},
)
OTHER_SINGLES = EbayCategory(
    "183050",
    "Non-sport trading card singles",
    {"Character": CHARACTER, **MADE, "Parallel/Variety": VARIATION, "Card Number": NUMBER, "Language": LANGUAGE},
    {},
)


def _sealed(category_id: str, name: str, sport_or_game: str, configuration: str) -> EbayCategory:
    boxes = {sport_or_game: SPORT_OR_GAME, **MADE, "Language": LANGUAGE}
    return EbayCategory(category_id, name, boxes, {"Configuration": configuration})


SEALED = {
    (CardKind.SEALED_BOX, False): _sealed("261332", "Sealed sports card boxes", "Sport", "Box"),
    (CardKind.SEALED_PACK, False): _sealed("261331", "Sealed sports card packs", "Sport", "Pack"),
    (CardKind.SEALED_BOX, True): _sealed("261044", "Sealed card game boxes", "Game", "Box"),
    (CardKind.SEALED_PACK, True): _sealed("183456", "Sealed card game packs", "Game", "Pack"),
}


def is_sealed(card: Card) -> bool:
    return card.kind in (CardKind.SEALED_BOX, CardKind.SEALED_PACK)


def category_of(card: Card) -> EbayCategory:
    """A sealed item of a sport or game that CARDLOT doesn't know counts as a game: the sports are all listed, and new
    games come out every year. The category's name is on the preview, so a person sees where it goes."""
    if is_sealed(card):
        is_game = bool(card.sport.strip()) and card.sport.strip().casefold() not in SPORTS_NAMES
        return SEALED[CardKind(card.kind), is_game]
    return {CardKind.GAME: GAME_SINGLES, CardKind.OTHER: OTHER_SINGLES}.get(CardKind(card.kind), SPORTS_SINGLES)


def details_for(card: Card, value_of: Callable[[str], str]) -> dict[str, str]:
    """What the card says, under eBay's names. ``value_of`` gives the words for one of the card's own fields."""
    category = category_of(card)
    found = {name: value_of(box.field) for name, box in category.boxes.items()} | category.fixed
    if "Sport" in found:
        found["Sport"] = EBAY_SPORTS.get(found["Sport"], found["Sport"])
    if "Game" in found:
        game = game_named(found["Game"]) or found["Game"]
        found["Game"] = EBAY_GAMES.get(game, game)
    return found
