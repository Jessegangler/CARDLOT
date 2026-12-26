"""What is printed on a card and what shape it is in, as every card request and response carries it (blueprint page 7,
'Card details' and 'Grading'). All optional: the form asks for each of them, and a scan fills in most."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ..models import CardKind


class CardFacts(BaseModel):
    """The names are the columns of ``models.Card``, and the lengths are theirs too."""

    model_config = ConfigDict(str_strip_whitespace=True)

    kind: CardKind = CardKind.SPORTS
    player: str = Field(default="", max_length=120)
    year: str = Field(default="", max_length=10)
    manufacturer: str = Field(default="", max_length=40)
    set_name: str = Field(default="", max_length=80)
    card_number: str = Field(default="", max_length=20)
    insert_name: str = Field(default="", max_length=80)
    variation: str = Field(default="", max_length=80)
    team: str = Field(default="", max_length=60)
    language: str = Field(default="", max_length=30)
    print_run: str = Field(default="", max_length=20)
    is_rookie: bool = False
    is_autographed: bool = False
    is_relic: bool = False
    is_color_match: bool = False
    is_number_match: bool = False
    graded_answer: Literal["", "Yes", "No"] = ""
    numbered_answer: Literal["", "Yes", "No"] = ""
    grader: str = Field(default="", max_length=20)
    grade: str = Field(default="", max_length=10)
    cert_number: str = Field(default="", max_length=30)
    condition: str = Field(default="", max_length=30)
    notes: str = Field(default="", max_length=500)
