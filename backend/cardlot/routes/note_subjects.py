"""The subjects of sticky notes (#515): /api/note-subjects. Everyone reads them; only the approver changes them."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..models import NoteSubject
from ..services import note_subjects

router = APIRouter(prefix="/api/note-subjects", tags=["todos"])


class SubjectIn(BaseModel):
    name: str = Field(max_length=40)


class SubjectChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, max_length=40)
    archived: bool | None = None


class OrderIn(BaseModel):
    ids: list[int]


class SubjectOut(BaseModel):
    id: int
    name: str
    archived: bool

    @classmethod
    def of(cls, subject: NoteSubject) -> SubjectOut:
        return cls(id=subject.id, name=subject.name, archived=subject.archived_at is not None)


@router.get("")
def list_subjects(session: DbSession, _user: CurrentUser) -> list[SubjectOut]:
    return [SubjectOut.of(each) for each in note_subjects.subjects(session)]


@router.post("", status_code=201)
def add_subject(body: SubjectIn, session: DbSession, user: CurrentUser) -> SubjectOut:
    subject = note_subjects.add(session, user, body.name)
    session.commit()
    return SubjectOut.of(subject)


@router.put("/order")
def reorder_subjects(body: OrderIn, session: DbSession, user: CurrentUser) -> list[SubjectOut]:
    ordered = note_subjects.reorder(session, user, body.ids)
    session.commit()
    return [SubjectOut.of(each) for each in ordered]


@router.patch("/{subject_id}")
def change_subject(subject_id: int, body: SubjectChange, session: DbSession, user: CurrentUser) -> SubjectOut:
    subject = note_subjects.change(session, user, subject_id, body.name, body.archived)
    session.commit()
    return SubjectOut.of(subject)
