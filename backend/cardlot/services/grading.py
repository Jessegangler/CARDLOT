"""Cards at the grader: what was sent where, when it should be back, and taking it in again (#219).

Sending books the grading entry (``purchases.send_to_grader``). Nothing here moves money. Cards sent before
submissions were kept have no submission; they are found by their status and their grading line.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardStatus, GradingCard, GradingSubmission, JournalEntry, JournalLine, User
from ..permissions import Permission, require
from .cards import load_card


@dataclass(frozen=True)
class Undescribed:
    """Cards at the grader without a submission, sent with one entry (None when no entry names them)."""

    entry: JournalEntry | None
    cards: list[Card]


@dataclass(frozen=True)
class ReturnedCard:
    card_id: int
    grade: str = ""
    cert_number: str = ""


def save_submission(
    session: Session,
    *,
    grader: str,
    sent_date: date,
    expected_return: date | None,
    entry: JournalEntry | None,
    added_cents: dict[int, int | None],
) -> GradingSubmission:
    """``added_cents`` is what each card's cost went up by, by card id."""
    _check_dates(sent_date, expected_return)
    submission = GradingSubmission(
        grader=grader.strip(),
        sent_date=sent_date,
        expected_return=expected_return,
        entry=entry,
        cards=[GradingCard(card_id=card_id, added_cents=cents) for card_id, cents in added_cents.items()],
    )
    session.add(submission)
    session.flush()
    return submission


def cards_out(submission: GradingSubmission) -> list[GradingCard]:
    """The submission's cards that are still at the grader."""
    return [
        sent for sent in submission.cards if sent.returned_date is None and sent.card.status == CardStatus.AT_GRADER
    ]


def open_submissions(session: Session) -> list[GradingSubmission]:
    """Submissions with a card still out: the first one due back first, those without a date last."""
    still_out = select(GradingCard.submission_id).join(Card).where(_still_out())
    return list(
        session.scalars(
            select(GradingSubmission)
            .where(GradingSubmission.id.in_(still_out))
            .order_by(GradingSubmission.expected_return.nulls_last(), GradingSubmission.sent_date, GradingSubmission.id)
        )
    )


def undescribed(session: Session) -> list[Undescribed]:
    """Cards at the grader that no open submission has, grouped by the entry that sent them."""
    described = select(GradingCard.card_id).where(GradingCard.returned_date.is_(None))
    cards = session.scalars(
        select(Card).where(Card.status == CardStatus.AT_GRADER, Card.id.not_in(described)).order_by(Card.serial)
    )
    groups: dict[int | None, Undescribed] = {}
    for card in cards:
        line = _grading_line(session, card.id)
        entry = line.entry if line else None
        groups.setdefault(entry.id if entry else None, Undescribed(entry, [])).cards.append(card)
    return list(groups.values())


def describe(
    session: Session,
    user: User | None,
    *,
    card_ids: list[int],
    grader: str,
    sent_date: date,
    expected_return: date | None,
) -> GradingSubmission:
    """Fill in where cards without a submission are. They must have been sent together."""
    require(user, "fill in grading submissions", Permission.BUY)
    group = next((each for each in undescribed(session) if {card.id for card in each.cards} >= set(card_ids)), None)
    if group is None:
        raise BookkeepingError("These cards were not sent together, or their details are already filled in.")
    lines = {card_id: _grading_line(session, card_id) for card_id in card_ids}
    submission = save_submission(
        session,
        grader=grader,
        sent_date=sent_date,
        expected_return=expected_return,
        entry=group.entry,
        added_cents={card_id: line.debit_cents if line else None for card_id, line in lines.items()},
    )
    audit.log(session, user, "grading.describe", "grading_submission", submission.id, _in_words(submission))
    return submission


def change(
    session: Session,
    user: User | None,
    submission_id: int,
    *,
    grader: str,
    sent_date: date,
    expected_return: date | None,
) -> GradingSubmission:
    """Correct a submission, such as a new return date from the grader."""
    require(user, "change grading submissions", Permission.EDIT_CARDS)
    submission = session.get(GradingSubmission, submission_id)
    if submission is None:
        raise NotFound(
            "These cards at the grader aren't on the list any more. Nothing was changed. Load this page again."
        )
    _check_dates(sent_date, expected_return)
    submission.grader, submission.sent_date, submission.expected_return = grader.strip(), sent_date, expected_return
    audit.log(session, user, "grading.change", "grading_submission", submission.id, _in_words(submission))
    return submission


def receive(session: Session, user: User | None, returned: list[ReturnedCard], returned_date: date) -> list[Card]:
    """B1 E: cards are back and can be listed again. No money moves, so no entry. All of them or none."""
    require(user, "receive graded cards", Permission.EDIT_CARDS)
    cards = [load_card(session, each.card_id) for each in returned]
    for card in cards:
        if card.status != CardStatus.AT_GRADER:
            raise BookkeepingError(f"Card {card.serial} is not at the grader.")
    if len({card.id for card in cards}) < len(cards):
        raise BookkeepingError("A card is in the list twice.")
    for card, each in zip(cards, returned, strict=True):
        sent = session.scalars(
            select(GradingCard).join(Card).where(GradingCard.card_id == card.id, _still_out())
        ).one_or_none()
        if sent:
            if returned_date < sent.submission.sent_date:
                raise BookkeepingError(f"{card.serial} can't be back before it was sent.")
            sent.returned_date = returned_date
        grade, cert_number = each.grade.strip(), each.cert_number.strip()
        if grade or cert_number:
            card.grade, card.cert_number = grade or card.grade, cert_number or card.cert_number
            card.grader = sent.submission.grader if sent else card.grader
            card.graded_answer, card.condition = "Yes", ""
        card.status = CardStatus.HOLD
        words = f"back from {sent.submission.grader if sent else 'the grader'}{f', grade {grade}' if grade else ''}"
        audit.log(session, user, "card.graded", "card", card.id, f"{card.serial}: {words}")
    session.flush()
    return cards


def due_soon(session: Session, today: date, days: int) -> int:
    """Submissions due back from today up to this many days ahead."""
    return len([s for s in open_submissions(session) if _is_between(s.expected_return, today, days)])


def late(session: Session, today: date) -> int:
    return len([s for s in open_submissions(session) if s.expected_return and s.expected_return < today])


def _is_between(day: date | None, today: date, days: int) -> bool:
    return day is not None and today <= day <= today + timedelta(days=days)


def _still_out():
    return (GradingCard.returned_date.is_(None)) & (Card.status == CardStatus.AT_GRADER)


def _grading_line(session: Session, card_id: int) -> JournalLine | None:
    """The line that sent the card to the grader: its newest grading line that still stands."""
    newest = (
        select(func.max(JournalLine.id))
        .join(JournalEntry)
        .where(
            JournalLine.card_id == card_id,
            JournalLine.is_grading,
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.reverses_entry_id.is_(None),
        )
    )
    return session.scalars(select(JournalLine).where(JournalLine.id == newest.scalar_subquery())).one_or_none()


def _check_dates(sent_date: date, expected_return: date | None) -> None:
    if expected_return and expected_return < sent_date:
        raise BookkeepingError("The expected return date is before the date sent.")


def _in_words(submission: GradingSubmission) -> str:
    due = f", due {submission.expected_return}" if submission.expected_return else ""
    return f"{len(submission.cards)} cards at {submission.grader}, sent {submission.sent_date}{due}"
