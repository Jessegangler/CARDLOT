"""The subjects a shop sorts its sticky notes by (#515), such as "Shipping". Set up under Settings › My business.

A subject only sorts: it never says who may see or change a note. Archiving one keeps the notes that have it."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import NoteSubject, User, utcnow
from ..permissions import Permission, require


def subjects(session: Session) -> list[NoteSubject]:
    """Every subject, the archived ones too so old notes can still say theirs, in the shop's order."""
    return list(session.scalars(select(NoteSubject).order_by(NoteSubject.position, NoteSubject.id)))


def pickable(session: Session, subject_id: int) -> NoteSubject:
    """The subject a note may be given."""
    subject = _subject(session, subject_id)
    if subject.archived_at is not None:
        raise BookkeepingError(f'"{subject.name}" is archived, so it can\'t be put on a note.')
    return subject


def add(session: Session, user: User | None, name: str) -> NoteSubject:
    require(user, "change the note subjects", Permission.BUSINESS)
    last = max((each.position for each in subjects(session)), default=0)
    subject = NoteSubject(name=_free_name(session, name), position=last + 1)
    session.add(subject)
    session.flush()
    audit.log(session, user, "note_subject.add", "note_subject", subject.id, subject.name)
    return subject


def change(
    session: Session, user: User | None, subject_id: int, name: str | None = None, archived: bool | None = None
) -> NoteSubject:
    require(user, "change the note subjects", Permission.BUSINESS)
    subject = _subject(session, subject_id)
    if archived is False and subject.archived_at is not None:
        _free_name(session, name or subject.name, subject)
    if name is not None:
        subject.name = _free_name(session, name, subject)
    if archived is not None:
        subject.archived_at = (subject.archived_at or utcnow()) if archived else None
    said = f"{subject.name} (archived)" if subject.archived_at else subject.name
    audit.log(session, user, "note_subject.change", "note_subject", subject.id, said)
    session.flush()
    return subject


def reorder(session: Session, user: User | None, ids: list[int]) -> list[NoteSubject]:
    """``ids`` come first, in this order. The rest keep their order after them."""
    require(user, "change the note subjects", Permission.BUSINESS)
    known = {each.id: each for each in subjects(session)}
    first = [known[each] for each in dict.fromkeys(ids) if each in known]
    ordered = first + [each for each in known.values() if each not in first]
    for position, subject in enumerate(ordered, start=1):
        subject.position = position
    audit.log(session, user, "note_subject.order", "note_subject", 0, ", ".join(each.name for each in ordered))
    session.flush()
    return ordered


def _subject(session: Session, subject_id: int) -> NoteSubject:
    subject = session.get(NoteSubject, subject_id)
    if subject is None:
        raise NotFound(f"There is no note subject number {subject_id}.")
    return subject


def _free_name(session: Session, name: str, mine: NoteSubject | None = None) -> str:
    """``name`` tidied, if no other subject in use has it."""
    tidy = " ".join(name.split())
    if not tidy:
        raise BookkeepingError("Give the subject a name.")
    for each in subjects(session):
        if each is not mine and each.archived_at is None and each.name.casefold() == tidy.casefold():
            raise BookkeepingError(f'There is already a subject called "{each.name}".')
    return tidy
