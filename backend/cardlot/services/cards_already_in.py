"""Which rows of a spreadsheet are cards that are in already (#433), so the same sheet with new rows doubles nothing.

A row is found by its own card number, its certificate number or its eBay item number. One card is one row, never more.
A row is only called "already in" when nothing speaks against it. Every other likeness is asked, and stays out until a
person says to bring it in. Nothing here changes a card.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict, deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..imports.any_sheet.drafts import CardDraft
from ..imports.any_sheet.fields import FIELD_BY_KEY
from ..imports.card_title import read_card_title
from ..models import Card
from .card_names import name_key

OWN, CERT, EBAY = "own_number", "cert_number", "ebay_item_id"
# A card has one of these for good. An eBay item number changes when the card is listed again.
STAYS_THE_SAME = (OWN, CERT)
NUMBERS = (*STAYS_THE_SAME, EBAY)
# Of the shorter title's words, how many the other one must have too.
WORDS_IN_COMMON = 0.5
CARDS_TO_COMPARE = 20

Looks = tuple[str, int, date | None]  # title, cost, purchase date


class Doubt(StrEnum):
    """Why a row is asked."""

    OTHER_CARD = "other_card"  # the number is the same, the card looks like another one
    SHARED_NUMBER = "shared_number"  # several cards or rows have the number
    OTHER_NUMBER = "other_number"  # one number is the same, another one isn't
    LOOKS_THE_SAME = "looks_the_same"  # the same title, cost and date, and no number to tell


@dataclass(frozen=True)
class KnownCard:
    """A card that is in, or a row of the sheet: what the two are compared by."""

    serial: str
    title: str
    cost_cents: int
    bought: date | None
    numbers: Mapping[str, str]  # only the ones it has
    details: Mapping[str, object]

    @property
    def looks(self) -> Looks:
        return (name_key(self.title), self.cost_cents, self.bought)


@dataclass(frozen=True)
class Asked:
    draft: CardDraft
    doubt: Doubt
    card: KnownCard  # the one it looks like


@dataclass
class Found:
    sure: list[tuple[CardDraft, KnownCard]] = field(default_factory=list)
    asked: list[Asked] = field(default_factory=list)


def find(session: Session, drafts: Sequence[CardDraft]) -> Found:
    return _Finder(_cards_in(session), drafts).find()


class _Finder:
    def __init__(self, cards: Sequence[KnownCard], drafts: Sequence[CardDraft]) -> None:
        self.cards = cards
        self.rows = [(draft, _as_card(draft)) for draft in drafts]
        self.open = set(range(len(drafts)))  # rows without an answer
        self.free = set(range(len(cards)))  # cards that no row is matched to
        self.with_number: dict[tuple[str, str], list[int]] = defaultdict(list)
        for place, card in enumerate(cards):
            for key in card.numbers.items():
                self.with_number[key].append(place)
        self.rows_with = Counter(key for _draft, row in self.rows for key in row.numbers.items())
        self.asked: dict[int, Asked] = {}
        self.found = Found()

    def find(self) -> Found:
        for kind in NUMBERS:
            self._pair_exact(kind)
        self._pair_by_number()
        self._ask_about_numbers()
        self._ask_about_looks()
        self.found.asked = [self.asked[index] for index in sorted(self.asked)]
        return self.found

    def _pair_exact(self, kind: str) -> None:
        """The same number, title, cost and date. It settles most rows of a number that several cards share."""
        cards: dict[tuple[str, Looks], deque[int]] = defaultdict(deque)
        for place in sorted(self.free):
            card = self.cards[place]
            if kind in card.numbers:
                cards[card.numbers[kind], card.looks].append(place)
        for index in sorted(self.open):
            row = self.rows[index][1]
            same = cards.get((row.numbers.get(kind, ""), row.looks))
            if same and not self._speaks_against(row, same[0]):
                self._pair(index, same.popleft())

    def _pair_by_number(self) -> None:
        """A number that one card and one row have. The price, the date and some words may have changed since."""
        for index in sorted(self.open):
            row = self.rows[index][1]
            for key in row.numbers.items():
                places = self.with_number.get(key, [])
                if len(places) != 1 or self.rows_with[key] != 1 or places[0] not in self.free:
                    continue
                if not self._speaks_against(row, places[0]) and not _is_another(row, self.cards[places[0]]):
                    self._pair(index, places[0])
                    break

    def _ask_about_numbers(self) -> None:
        for index in sorted(self.open):
            draft, row = self.rows[index]
            for key in row.numbers.items():
                places = self.with_number.get(key, [])[:CARDS_TO_COMPARE]
                if key[0] == CERT:  # two graders can use the same number
                    places = [place for place in places if not _graders_differ(row, self.cards[place])]
                if not places:
                    continue
                likely = next((place for place in places if self.cards[place].looks[0] == row.looks[0]), places[0])
                if len(places) > 1 or self.rows_with[key] > 1:
                    doubt = Doubt.SHARED_NUMBER
                else:
                    doubt = Doubt.OTHER_CARD if _is_another(row, self.cards[likely]) else Doubt.OTHER_NUMBER
                self._ask(index, Asked(draft, doubt, self.cards[likely]))
                break

    def _ask_about_looks(self) -> None:
        """Only where no number can tell them apart. Two copies in the sheet and one card: one row is asked."""
        cards: dict[Looks, dict[frozenset[str], deque[int]]] = defaultdict(lambda: defaultdict(deque))
        for place in sorted(self.free):
            card = self.cards[place]
            cards[card.looks][_lasting(card)].append(place)
        for index in sorted(self.open):
            draft, row = self.rows[index]
            for numbers, places in cards.get(row.looks, {}).items():
                if places and not numbers & _lasting(row):
                    self._ask(index, Asked(draft, Doubt.LOOKS_THE_SAME, self.cards[places.popleft()]))
                    break

    def _speaks_against(self, row: KnownCard, place: int) -> bool:
        """Another number of the two differs, or belongs to another card."""
        card = self.cards[place]
        if _graders_differ(row, card):
            return True
        differing = [key for key in row.numbers.items() if card.numbers.get(key[0]) != key[1]]
        return any(key in self.with_number or key[0] in _lasting(card) for key in differing)

    def _pair(self, index: int, place: int) -> None:
        self.open.remove(index)
        self.free.remove(place)
        self.found.sure.append((self.rows[index][0], self.cards[place]))

    def _ask(self, index: int, asked: Asked) -> None:
        self.open.remove(index)
        self.asked[index] = asked


def _cards_in(session: Session) -> list[KnownCard]:
    columns = (
        *(Card.serial, Card.description, Card.cost_cents, Card.purchase_date, Card.extra_fields, Card.ebay_item_id),
        *(Card.cert_number, Card.player, Card.card_number, Card.grader),
    )
    own_label = FIELD_BY_KEY[OWN].label
    return [
        KnownCard(
            serial=card.serial,
            title=card.description,
            cost_cents=card.cost_cents,
            bought=card.purchase_date,
            numbers=_numbers((card.extra_fields or {}).get(own_label), card.cert_number, card.ebay_item_id),
            details={"player": card.player, "card_number": card.card_number, "grader": card.grader},
        )
        for card in session.execute(select(*columns).order_by(Card.id))
    ]


def _as_card(draft: CardDraft) -> KnownCard:
    details = draft.details
    return KnownCard(
        serial="",
        title=str(details["description"]),
        cost_cents=int(details["cost_cents"]),
        bought=details.get("purchase_date"),
        numbers=_numbers(draft.own_number, details.get("cert_number"), details.get("ebay_item_id")),
        details=details,
    )


def _numbers(own: object, cert: object, ebay: object) -> dict[str, str]:
    # Excel drops the zeros at the start of a certificate number, and some people write "PSA" before it.
    cert_digits = "".join(re.findall(r"\d", str(cert or ""))).lstrip("0")
    numbers = {OWN: name_key(str(own or "")), CERT: cert_digits, EBAY: str(ebay or "").strip()}
    return {kind: number for kind, number in numbers.items() if number}


def _lasting(card: KnownCard) -> frozenset[str]:
    return frozenset(kind for kind in STAYS_THE_SAME if kind in card.numbers)


def _graders_differ(one: KnownCard, other: KnownCard) -> bool:
    graders = {str(card.details.get("grader") or "") for card in (one, other)}
    return len(graders) == 2 and "" not in graders


def _is_another(one: KnownCard, other: KnownCard) -> bool:
    """The titles or players are clearly not of the same card. A few other words, or a longer title, are fine."""
    if name_key(one.title) == name_key(other.title):
        return False
    words, other_words = _words(one.title), _words(other.title)
    if len(words & other_words) < WORDS_IN_COMMON * min(len(words), len(other_words)):
        return True
    return any(
        said and other_said and not (said <= other_said or other_said <= said)
        for said, other_said in ((_fact(one, name), _fact(other, name)) for name in ("player", "card_number"))
    )


def _fact(card: KnownCard, name: str) -> set[str]:
    return _words(str(card.details.get(name) or getattr(read_card_title(card.title), name)))


def _words(text: str) -> set[str]:
    return set(re.findall(r"\w+", text.casefold()))
