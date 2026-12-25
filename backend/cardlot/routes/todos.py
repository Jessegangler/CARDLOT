"""Home's to-do lists and sticky notes (#149): /api/tasks and /api/notes. Every partner sees every list."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..models import StickyNote, Todo
from ..services import business, todos

router = APIRouter(prefix="/api", tags=["todos"])


class TodoIn(BaseModel):
    owner: str = Field(max_length=40)
    text: str = Field(default="", max_length=500)
    due: date | None = None
    from_name: str = Field(default="", max_length=40)
    from_note: bool = False
    made_for: str | None = Field(default=None, max_length=80)


class TodoChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str | None = Field(default=None, max_length=500)
    due: date | None = None
    done: bool | None = None
    owner: str | None = Field(default=None, max_length=40)


class TodoOut(BaseModel):
    id: int
    owner: str
    text: str
    due: date | None
    from_name: str
    from_note: bool
    made_for: str | None
    done_at: datetime | None
    created_at: datetime

    @classmethod
    def of(cls, todo: Todo) -> TodoOut:
        return cls(**{name: getattr(todo, name) for name in cls.model_fields})


class NoteIn(BaseModel):
    to_name: str = Field(max_length=40)
    from_name: str = Field(default="", max_length=40)
    text: str = Field(default="", max_length=500)
    x: int = 30
    y: int = 24
    rot: int = 0
    subject_id: int | None = None
    # The note this one replaces when it is given to someone else.
    handed_from: int | None = None


class NoteChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str | None = Field(default=None, max_length=500)
    x: int | None = None
    y: int | None = None
    rot: int | None = None
    subject_id: int | None = None


class NoteOut(BaseModel):
    id: int
    to_name: str
    from_name: str
    text: str
    x: int
    y: int
    rot: int
    subject_id: int | None
    created_at: datetime

    @classmethod
    def of(cls, note: StickyNote) -> NoteOut:
        return cls(**{name: getattr(note, name) for name in cls.model_fields})


class ScoreOut(BaseModel):
    owner: str
    early: int
    on_time: int
    late: int
    missed: int


@router.get("/tasks")
def list_todos(session: DbSession, _user: CurrentUser) -> list[TodoOut]:
    return [TodoOut.of(todo) for todo in todos.todos(session)]


@router.get("/tasks/scoreboard")
def scoreboard(month: str, session: DbSession, _user: CurrentUser) -> list[ScoreOut]:
    """Who's keeping up: per partner, the to-dos due in the month done early, on time, late, or missed."""
    today = business.today(session)
    return [ScoreOut(**vars(score)) for score in todos.scoreboard(session, month, today)]


@router.post("/tasks", status_code=201)
def add_todo(body: TodoIn, session: DbSession, user: CurrentUser) -> TodoOut:
    todo = todos.add_todo(session, user, **body.model_dump())
    session.commit()
    return TodoOut.of(todo)


@router.patch("/tasks/{todo_id}")
def change_todo(todo_id: int, body: TodoChange, session: DbSession, user: CurrentUser) -> TodoOut:
    todo = todos.change_todo(session, user, todo_id, body.model_dump(exclude_unset=True))
    session.commit()
    return TodoOut.of(todo)


@router.delete("/tasks/{todo_id}")
def delete_todo(todo_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    todos.delete_todo(session, user, todo_id)
    session.commit()
    return {"deleted": True}


def _signed_in(request: Request) -> bool:
    """Real sign-in (CARDLOT_SIGN_IN): only then does each partner have their own login to check notes against."""
    return bool(request.app.state.sign_in_required)


@router.get("/notes")
def list_notes(session: DbSession, _user: CurrentUser) -> list[NoteOut]:
    return [NoteOut.of(note) for note in todos.notes(session)]


@router.post("/notes", status_code=201)
def add_note(body: NoteIn, request: Request, session: DbSession, user: CurrentUser) -> NoteOut:
    note = todos.add_note(session, user, signed_in=_signed_in(request), **body.model_dump())
    session.commit()
    return NoteOut.of(note)


@router.patch("/notes/{note_id}")
def change_note(note_id: int, body: NoteChange, request: Request, session: DbSession, user: CurrentUser) -> NoteOut:
    note = todos.change_note(session, user, note_id, body.model_dump(exclude_unset=True), _signed_in(request))
    session.commit()
    return NoteOut.of(note)


@router.delete("/notes/{note_id}")
def delete_note(note_id: int, request: Request, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    todos.delete_note(session, user, note_id, _signed_in(request))
    session.commit()
    return {"deleted": True}
