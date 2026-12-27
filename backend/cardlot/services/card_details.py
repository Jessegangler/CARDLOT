"""What a listing and a price check know about a card (#227): the details saved on the card first, and its title
only where the saved detail is blank. Nothing is guessed: a detail neither of them gives stays blank."""

from __future__ import annotations

import re
from dataclasses import dataclass, replace

from ..models import Card, CardKind
from .card_match import CARD_NUMBER, PRINT_RUN, YEAR, CardFacts, Grade, read_title

# "2025 Topps Chrome - Ben Rice #139": two words between the dash and the number are the player.
TITLE_PLAYER = re.compile(r" - ([^\W\d_][\w.'’-]*\s[^\W\d_][\w.'’-]*)\s#")
TITLE_ROOKIE = re.compile(r"\b(RC|rookie)\b", re.IGNORECASE)
# The "Graded by" choices on Card details, as grading companies are written in titles. "Other" has none.
GRADER_IN_TITLES = {"PSA": "PSA", "Beckett": "BGS", "SGC": "SGC", "CGC": "CGC"}
# The grades eBay takes for cards: 1 to 10 in half steps.
GRADES = frozenset({"10", *(f"{whole}{half}" for whole in range(1, 10) for half in ("", ".5"))})


class GradeNotClear(ValueError):
    """The card is marked as graded, but the grading company or the grade can't be read."""


@dataclass(frozen=True)
class ListingFacts:
    player: str
    year: str
    card_number: str
    team: str
    manufacturer: str
    set_name: str
    insert_name: str
    variation: str
    is_rookie: bool
    is_autographed: bool
    grade: Grade | None
    cert_number: str


def listing_facts(card: Card, *, unclear_grade_ok: bool = False) -> ListingFacts:
    """Raises ``GradeNotClear`` for a grade that eBay could not be told, unless ``unclear_grade_ok``: then the
    title's grade is used, as for a preview that lists the problem instead."""
    title = read_title(card.description)
    is_sports = card.kind == CardKind.SPORTS  # only their titles are read for a player, a rookie or an autograph
    player = TITLE_PLAYER.search(card.description) if is_sports else None
    number = CARD_NUMBER.search(card.description)
    try:
        grade = saved_grade(card)
    except GradeNotClear:
        if not unclear_grade_ok:
            raise
        grade = None
    if card.kind in (CardKind.SEALED_BOX, CardKind.SEALED_PACK):
        grade, title = None, replace(title, grade=None)  # a box is new and closed: it has no grade
    return ListingFacts(
        player=card.player.strip() or (player.group(1) if player else ""),
        year=card.year.strip() or title.year,
        card_number=_card_number(card.card_number) or (number.group(1) if number else ""),
        team=card.team.strip(),
        manufacturer=card.manufacturer.strip(),
        set_name=card.set_name.strip(),
        insert_name=card.insert_name.strip(),
        variation=card.variation.strip(),
        is_rookie=is_sports and (card.is_rookie or bool(TITLE_ROOKIE.search(card.description))),
        is_autographed=card.is_autographed or (is_sports and "auto" in title.words),
        grade=grade or title.grade,
        cert_number=card.cert_number.strip() if grade else "",
    )


def price_facts(card: Card) -> CardFacts:
    """The title's facts, with the saved year, number, print run and grade in their place, so a card with a short
    title can still be looked up. The saved player's name is added only when the title names nobody: a name written
    two ways ("Jr." or not) must not stop a title that was clear already from matching. An unclear saved grade is
    left out."""
    title = read_title(card.description)
    year = YEAR.search(card.year)
    print_run = PRINT_RUN.search(card.print_run)
    try:
        grade = saved_grade(card)
    except GradeNotClear:
        grade = None
    return CardFacts(
        year=year.group(1) if year else title.year,
        number=_card_number(card.card_number).lower() or title.number,
        print_run=print_run.group(1) if print_run else title.print_run,
        grade=grade or title.grade,
        words=title.words if title.identity else title.words | read_title(card.player).words,
    )


def saved_grade(card: Card) -> Grade | None:
    """None when the card's details say nothing about grading."""
    grader, grade = card.grader.strip(), card.grade.strip()
    if not grader and not grade:
        return None
    if not grader or not grade:
        raise GradeNotClear(f'{card.serial}: fill in both "Graded by" and "Grade" in its details, or clear both.')
    if grader not in GRADER_IN_TITLES:
        raise GradeNotClear(
            f'{card.serial}: eBay has no choice for the grading company "{grader}". '
            "Pick PSA, Beckett, SGC or CGC in its details, or clear the grade to list it as ungraded."
        )
    number = grade.removesuffix(".0")
    if number not in GRADES:
        raise GradeNotClear(f'{card.serial}: eBay takes no grade "{grade}". Use a number such as 10 or 9.5.')
    return Grade(GRADER_IN_TITLES[grader], number)


def _card_number(saved: str) -> str:
    return saved.strip().lstrip("#").strip()
