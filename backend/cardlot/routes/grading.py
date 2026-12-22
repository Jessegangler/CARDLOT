"""The At grader page: /api/inventory/grading. Sending cards is a money event (routes/events.py). See
services/grading.py."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import Card, GradingSubmission, JournalEntry
from ..services import grading
from .events import CardOut

router = APIRouter(prefix="/api/inventory/grading", tags=["grading"])


class SentCardOut(BaseModel):
    id: int
    serial: str
    description: str
    added_cents: int | None

    @classmethod
    def of(cls, card: Card, added_cents: int | None) -> SentCardOut:
        return cls(id=card.id, serial=card.serial, description=card.description, added_cents=added_cents)


class SentEntryOut(BaseModel):
    """The entry that booked the fee. Its reference names the grader."""

    id: int
    entry_date: date
    reference: str
    status: str

    @classmethod
    def of(cls, entry: JournalEntry | None) -> SentEntryOut | None:
        if entry is None:
            return None
        return cls(id=entry.id, entry_date=entry.entry_date, reference=entry.reference, status=entry.status.value)


class SubmissionOut(BaseModel):
    """``cards`` are the ones still at the grader; ``returned`` counts the others."""

    id: int
    grader: str
    sent_date: date
    expected_return: date | None
    cards: list[SentCardOut]
    returned: int
    entry: SentEntryOut | None

    @classmethod
    def of(cls, submission: GradingSubmission) -> SubmissionOut:
        out = grading.cards_out(submission)
        return cls(
            id=submission.id,
            grader=submission.grader,
            sent_date=submission.sent_date,
            expected_return=submission.expected_return,
            cards=[SentCardOut.of(sent.card, sent.added_cents) for sent in out],
            returned=len(submission.cards) - len(out),
            entry=SentEntryOut.of(submission.entry),
        )


class UndescribedOut(BaseModel):
    entry: SentEntryOut | None
    cards: list[SentCardOut]


class AtGraderOut(BaseModel):
    submissions: list[SubmissionOut]
    without_details: list[UndescribedOut]


class DetailsIn(BaseModel):
    grader: str = Field(min_length=1, max_length=20)
    sent_date: date
    expected_return: date | None = None


class DescribeIn(DetailsIn):
    card_ids: list[int] = Field(min_length=1)


class ReturnedCardIn(BaseModel):
    card_id: int
    grade: str = Field(default="", max_length=10)
    cert_number: str = Field(default="", max_length=30)


class ReceivedIn(BaseModel):
    returned_date: date
    cards: list[ReturnedCardIn] = Field(min_length=1)


@router.get("")
def at_grader(session: DbSession, _user: CurrentUser) -> AtGraderOut:
    return AtGraderOut(
        submissions=[SubmissionOut.of(submission) for submission in grading.open_submissions(session)],
        without_details=[
            UndescribedOut(
                entry=SentEntryOut.of(group.entry), cards=[SentCardOut.of(card, None) for card in group.cards]
            )
            for group in grading.undescribed(session)
        ],
    )


@router.post("")
def describe(body: DescribeIn, session: DbSession, user: CurrentUser) -> SubmissionOut:
    """Fill in the details of cards that were sent before submissions were kept."""
    submission = grading.describe(session, user, **body.model_dump())
    session.commit()
    return SubmissionOut.of(submission)


@router.put("/{submission_id}")
def change(submission_id: int, body: DetailsIn, session: DbSession, user: CurrentUser) -> SubmissionOut:
    submission = grading.change(session, user, submission_id, **body.model_dump())
    session.commit()
    return SubmissionOut.of(submission)


@router.post("/received")
def received(body: ReceivedIn, session: DbSession, user: CurrentUser) -> list[CardOut]:
    """Cards are back: on Hold again, with their grade and cert number. All of them or none."""
    returned = [grading.ReturnedCard(**card.model_dump()) for card in body.cards]
    cards = grading.receive(session, user, returned, body.returned_date)
    session.commit()
    return [CardOut.of(card) for card in cards]
