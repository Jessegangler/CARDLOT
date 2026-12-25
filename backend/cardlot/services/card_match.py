"""Reads a card's title, and tells whether an eBay listing's title is the same card.

It would rather miss a match than price a card from the wrong one: a base card and its /50 parallel share almost
every word. So the year, player, parallel, print run and grade must all agree; only filler words may differ.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

GRADE = re.compile(r"\b(PSA|BGS|BVG|SGC|CGC|CSG|TAG|HGA)[\s-]*(10|[1-9](?:\.5)?)(?![\d.])", re.IGNORECASE)
PRINT_RUN = re.compile(r"(?<![\w])(?:\d{1,4})?\s?/\s?(\d{1,5})\b")
CARD_NUMBER = re.compile(r"#\s?([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)")
YEAR = re.compile(r"\b((?:19|20)\d{2})(?:-(?:\d{4}|\d{2}))?\b")
# Our sheet keeps some long reference numbers in brackets, e.g. "(128017280393)".
REFERENCE_NUMBER = re.compile(r"\(\d{8,}\)")

# Words sellers leave out or add freely. They say nothing about which card it is.
FILLER_WORDS = frozenset(
    "a an and the of rc rookie rookies rated card cards trading sports topps panini flagship series base set "
    "nba nfl mlb nhl ufc fifa wwe baseball basketball football hockey soccer mint gem nm graded new".split()
)
# Products and parallels: they make it a different card with its own price, so both titles must have the same ones.
VARIANT_WORDS = frozenset(
    "chrome bowman optic donruss heritage finest select mosaic museum cosmic stadium archives update inception "
    "contenders hoops illusions fleer draft allen ginter gallery tribute "
    "refractor xfractor superfractor prizm prizms holo foil foilboard rainbow mojo raywave wave velocity shimmer "
    "sparkle glitter sandglitter lava ice disco scope hyper pulsar cracked shock bubbles sepia negative speckle "
    "atomic geometric gold silver bronze black white red blue green purple orange pink yellow aqua teal lime neon "
    "auto autograph patch relic jersey signature signatures variation sp ssp image mini jumbo die sapphire logofractor "
    "opening holiday border".split()
)
SAME_WORD = {"autographed": "auto", "autograph": "auto", "autos": "auto", "prizms": "prizm", "refractors": "refractor"}
NOT_ONE_CARD = re.compile(
    r"\b(lot|lots|you pick|u pick|pick your|choose|complete your set|reprint|custom|digital|break|proxy)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Grade:
    company: str
    grade: str


@dataclass(frozen=True)
class CardFacts:
    """What a title says about the card. Empty text means the title does not say."""

    year: str
    number: str
    print_run: str
    grade: Grade | None
    words: frozenset[str]
    one_card: bool = True  # not a lot, a reprint or "pick your card"

    @property
    def variant(self) -> frozenset[str]:
        return self.words & VARIANT_WORDS

    @property
    def identity(self) -> frozenset[str]:
        """The words a matching title must have: the player, and the insert's name."""
        return self.words - VARIANT_WORDS - FILLER_WORDS

    @property
    def must_be_equal(self) -> tuple:
        """Two titles that differ in any of these are never the same card."""
        return self.year, self.grade, self.print_run, self.variant

    @property
    def clear_enough(self) -> bool:
        """Without a year and a name, too many different cards would match."""
        return bool(self.year and self.identity)


def read_title(title: str) -> CardFacts:
    text = _plain(REFERENCE_NUMBER.sub(" ", title))
    grade, year = GRADE.search(text), YEAR.search(text)
    number, print_run = CARD_NUMBER.search(text), PRINT_RUN.search(text)
    # What is left after the numbers are taken out are the words.
    rest = text
    for pattern in (GRADE, CARD_NUMBER, PRINT_RUN, YEAR):
        rest = pattern.sub(" ", rest)
    return CardFacts(
        year=year.group(1) if year else "",
        number=number.group(1).lower() if number else "",
        print_run=print_run.group(1) if print_run else "",
        grade=Grade(grade.group(1).upper(), grade.group(2)) if grade else None,
        words=frozenset(_words(rest)),
        one_card=not NOT_ONE_CARD.search(title),
    )


def same_card(ours: CardFacts, theirs: CardFacts) -> bool:
    if not theirs.one_card or ours.must_be_equal != theirs.must_be_equal:
        return False
    # Many sellers leave the card number out, so only a different number rules a listing out.
    if ours.number and theirs.number and ours.number != theirs.number:
        return False
    return ours.identity <= theirs.words


def search_words(facts: CardFacts) -> str:
    """What to type in eBay's search: eBay wants every word in the title, so the filler words stay out."""
    grade = [facts.grade.company, facts.grade.grade] if facts.grade else []
    return " ".join([facts.year, *sorted(facts.identity), *sorted(facts.variant), *grade]).strip()


def _plain(text: str) -> str:
    """Accents off, so "Jokić" and "Jokic" are the same name."""
    if text.isascii():
        return text
    return "".join(char for char in unicodedata.normalize("NFKD", text) if not unicodedata.combining(char))


def _words(text: str) -> list[str]:
    # "X-Fractor", "De'Aaron" and "St." are written many ways; without their marks they read the same.
    joined = re.sub(r"(?<=\w)['’.](?=\w)", "", text.lower()).replace("x-fractor", "xfractor")
    return [SAME_WORD.get(word, word) for word in re.findall(r"[a-z0-9]+", joined)]
