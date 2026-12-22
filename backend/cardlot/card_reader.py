"""Reads a trading card's details from its scan, with Claude (https://platform.claude.com/docs). No business rules here.

It only suggests: the answer fills in the add-inventory form, and a person checks it before anything is saved.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass
from typing import Literal

import anthropic
from pydantic import BaseModel, ValidationError

from .errors import BookkeepingError

MODEL = "claude-opus-5-6"
MAX_ANSWER_TOKENS = 16000
REQUEST_TIMEOUT_SECONDS = 60
# If the model's safety check wrongly stops a card, the API tries another model by itself.
FALLBACK_BETA = "server-side-fallback-2026-07-01"

INSTRUCTIONS = """\
These are scans of one trading card: the front and, when there is a second picture, the back. Fill in its details for \
an inventory record.

- Go by what is printed on the card. The back usually has the card number, the year and the maker. Use what you know \
about card sets only to name the set, the insert and the parallel.
- Leave a text field empty when the card does not show it. Never guess a number.
- player: the full name in normal capitals. Several players are separated by commas.
- year: the season the card is from, such as 2025 or 2025-26.
- manufacturer: the brand, such as Topps, Panini or Upper Deck.
- set_name: the set without the year or the manufacturer, such as Chrome or Series 1.
- card_number: without the # sign.
- insert_name: the insert or subset, such as Power Players. Empty for a base card.
- variation: the parallel or finish, such as Purple Rainbow Foil. Empty for a plain base card.
- print_run: as stamped on the card, such as 20/25. Empty when it is not numbered.
- is_relic: true when a piece of jersey, patch or other memorabilia is set in the card.
- grader, grade, cert_number: only from the label of a grading company's case.
- unsure: the fields a person should check, because the picture is unclear or more than one answer fits.
"""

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
    """What the scan shows. The names are those of ``routes.card_facts.CardFacts``, and sport is spelled as the
    screens spell it."""

    player: str
    sport: Sport
    year: str
    manufacturer: str
    set_name: str
    card_number: str
    insert_name: str
    variation: str
    team: str
    print_run: str
    is_rookie: bool
    is_autographed: bool
    is_relic: bool
    grader: str
    grade: str
    cert_number: str
    unsure: list[ReadField]


@dataclass(frozen=True)
class Scan:
    data: bytes
    content_type: str


class CardReaderError(BookkeepingError):
    """The scan could not be read. The message says what to do."""


class CardReader:
    def __init__(self, api_key: str, base_url: str | None = None) -> None:
        self._client = anthropic.Anthropic(api_key=api_key, base_url=base_url, timeout=REQUEST_TIMEOUT_SECONDS)

    def read(self, scans: list[Scan]) -> CardReading:
        """``scans`` is the front and, if there is one, the back."""
        try:
            answer = self._client.beta.messages.parse(
                model=MODEL,
                max_tokens=MAX_ANSWER_TOKENS,
                betas=[FALLBACK_BETA],
                fallbacks="default",
                output_config={"effort": "medium"},
                output_format=CardReading,
                messages=[
                    {"role": "user", "content": [*map(_image, scans), {"type": "text", "text": INSTRUCTIONS}]},
                ],
            )
        except ValidationError as error:
            raise CardReaderError("The scan could not be read. Scan it again, or fill the card in by hand.") from error
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as error:
            raise CardReaderError(
                "The card reader's key was refused. Jesse needs to check it on the server."
            ) from error
        except anthropic.RateLimitError as error:
            raise CardReaderError("The card reader is busy. Wait a minute, then scan it again.") from error
        except anthropic.APIStatusError as error:
            raise CardReaderError(f"The card reader refused the scan: {error.message}") from error
        except anthropic.APIConnectionError as error:
            raise CardReaderError("Could not reach the card reader. Fill the card in by hand, or try again.") from error
        if answer.stop_reason != "end_turn" or answer.parsed_output is None:
            raise CardReaderError("The scan could not be read. Scan it again, or fill the card in by hand.")
        return answer.parsed_output


def _image(scan: Scan) -> dict:
    data = base64.standard_b64encode(scan.data).decode("ascii")
    return {"type": "image", "source": {"type": "base64", "media_type": scan.content_type, "data": data}}
