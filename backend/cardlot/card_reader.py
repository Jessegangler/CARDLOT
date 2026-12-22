"""The one place where a program that reads card pictures plugs in. That program is being written separately.

To connect it: write a class with the ``read`` method of ``CardReader`` below, and return it from ``load_card_reader``.
Nothing else has to change: the add-inventory forms already send every picture to ``routes/card_scans.py`` and fill in
what comes back. It only suggests, and a person checks the form before anything is saved. Until then
``load_card_reader`` returns None: pictures are kept with the card and a person fills in the boxes.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel

from .errors import BookkeepingError

Sport = Literal[
    "Baseball",
    "Basketball",
    "Football",
    "Hockey",
    "Soccer",
    "Golf",
    "Tennis",
    "Boxing / MMA",
    "Wrestling",
    "Racing",
    "Multi-sport",
    "",
]
ReadField = Literal[
    "player",
    "sport",
    "year",
    "manufacturer",
    "set_name",
    "card_number",
    "insert_name",
    "variation",
    "team",
    "print_run",
    "is_rookie",
    "is_autographed",
    "is_relic",
    "grader",
    "grade",
    "cert_number",
]


class CardReading(BaseModel):
    """What the pictures show. Leave out what they don't show. The names are those of ``routes.card_facts.CardFacts``,
    which says how long each may be, and sport is spelled as the screens spell it."""

    player: str = ""
    sport: Sport = ""
    year: str = ""
    manufacturer: str = ""
    set_name: str = ""
    card_number: str = ""
    insert_name: str = ""
    variation: str = ""
    team: str = ""
    print_run: str = ""
    is_rookie: bool = False
    is_autographed: bool = False
    is_relic: bool = False
    grader: str = ""
    grade: str = ""
    cert_number: str = ""
    # The fields a person should check. The form marks them yellow.
    unsure: list[ReadField] = []


@dataclass(frozen=True)
class CardPicture:
    """A JPEG, PNG or WebP picture. ``content_type`` says which, such as ``image/jpeg``."""

    data: bytes
    content_type: str


class CardReaderError(BookkeepingError):
    """Raise this when a card cannot be read. The form shows the message, so say what to do."""


class CardReader(Protocol):
    def read(self, front: CardPicture, back: CardPicture | None) -> CardReading: ...


def load_card_reader() -> CardReader | None:
    return None
