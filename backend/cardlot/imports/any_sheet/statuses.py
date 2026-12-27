"""Their words for where a card stands: "on eBay", "in the safe", "at PSA"."""

from __future__ import annotations

import re

from ...models import CardStatus, Channel

# "Sold unopened" is sold, so these words only say that a box is in stock when nothing else in the cell fits.
NOT_OPENED = re.compile(
    r"\b(?:(?:not|never|\w+n['’]?t) (?:(?:yet|been|be) )*|un[- ]?|to be )(?:opened|ripped)\b", re.IGNORECASE
)
# The first that fits. "Not listed" must be read before "listed".
STATUS_WORDS = (
    (CardStatus.HOLD, r"unsold|unlisted|not (?:yet )?(?:sold|listed|for sale)|to (?:be )?list|need(?:s)? list\w*"),
    (CardStatus.GIVEN_AWAY, r"given? away|giveaway|gift\w*|donated"),
    (CardStatus.LOST, r"lost|missing|stolen|destroyed"),
    (CardStatus.OPENED, r"opened|ripped"),
    (CardStatus.SOLD, r"sold|traded|shipped|delivered"),
    (CardStatus.WITH_SELLER, r"consign\w*"),
    (
        CardStatus.AT_GRADER,
        r"at (?:psa|bgs|sgc|cgc|beckett|grad\w*)|(?:out|sent|away) (?:to|for|at) .*|grading|submitted",
    ),
    (CardStatus.LISTED, r"listed|active|live|for sale|on ebay|ebay|on whatnot"),
    (
        CardStatus.HOLD,
        r"hold|holding|keep\w*|pc|personal collection|in (?:stock|hand|inventory)|available|have|owned|raw",
    ),
)
PLACES = re.compile(
    r"\b(?:safe|vault|box|bin|crate|drawer|shelf|binder|closet|showcase|display|bank|storage|office|case)\b", re.I
)
CHANNELS = (
    (Channel.EBAY, r"ebay"),
    (Channel.WHATNOT, r"whatnot"),
    (Channel.TRADE, r"trade\w*"),
    (Channel.CONSIGNMENT, r"consign\w*"),
    (Channel.IN_PERSON, r"in person|card show|show|shop|store|local|cash"),
    (Channel.DIRECT, r"direct|instagram|facebook|fb|ig|private|venmo|paypal"),
)
YES = {"yes", "y", "x", "true", "✓", "1"}
NO = {"no", "n", "false", "0"}


def read_status(text: str) -> CardStatus | None:
    """None when their word is not one we know."""
    other_words = NOT_OPENED.sub(" ", text)
    found = next((status for status, words in STATUS_WORDS if _says(words, other_words)), None)
    return CardStatus.HOLD if found is None and (other_words != text or is_a_place(text)) else found


def is_a_place(text: str) -> bool:
    return bool(PLACES.search(text))


def read_channel(text: str) -> Channel | None:
    return next((channel for channel, words in CHANNELS if _says(words, text)), None)


def says_no(text: str) -> bool:
    return text.casefold() in NO


def says_yes(text: str) -> bool:
    return text.casefold() in YES


def _says(words: str, text: str) -> bool:
    return bool(re.search(rf"\b(?:{words})\b", text, re.IGNORECASE))
