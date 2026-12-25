"""Home's to-do lists and sticky notes, kept on the server so every partner sees them (#149).

Every partner sees and can change every list, as Home works. The accountant's login only reads. Each change writes
the audit log. Deleting hides the row, so History and "Who's keeping up" stay right.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound, PermissionDenied
from ..models import Notification, StickyNote, Todo, User, as_utc, utcnow
from ..permissions import Permission, require
from . import business, note_subjects
from .notifications import STICKY_NOTE, TODO_OVERDUE

BOARD_LIMIT = 5000  # how far a note may sit on the board, either way


def _todo(session: Session, todo_id: int) -> Todo:
    todo = session.get(Todo, todo_id)
    if todo is None or todo.deleted_at is not None:
        raise NotFound(f"There is no to-do number {todo_id}.")
    return todo


def _note(session: Session, note_id: int) -> StickyNote:
    note = session.get(StickyNote, note_id)
    if note is None or note.deleted_at is not None:
        raise NotFound(f"There is no sticky note number {note_id}.")
    return note


def _name(value: str, what: str) -> str:
    name = value.strip()
    if not name:
        raise BookkeepingError(f"Say {what}.")
    return name


def todos(session: Session) -> list[Todo]:
    """Every partner's to-dos that are not deleted, done or not, oldest first."""
    return list(session.scalars(select(Todo).where(Todo.deleted_at.is_(None)).order_by(Todo.id)))


def add_todo(
    session: Session,
    user: User,
    owner: str,
    text: str,
    due: date | None,
    from_name: str = "",
    from_note: bool = False,
    made_for: str | None = None,
) -> Todo:
    """``made_for`` names the suggestion it comes from. One already made from it is given back as it is (#517)."""
    require(user, "add to-dos", Permission.TEAM)
    if made_for:
        made = session.scalars(select(Todo).where(Todo.made_for == made_for, Todo.deleted_at.is_(None))).first()
        if made is not None:
            return made
    todo = Todo(
        owner=_name(owner, "whose to-do it is"),
        text=text.strip(),
        due=due,
        from_name=from_name.strip(),
        from_note=from_note,
        made_for=made_for,
        created_by_id=user.id,
    )
    session.add(todo)
    session.flush()
    audit.log(session, user, "todo.add", "todo", todo.id, f"{todo.owner}: {todo.text}")
    return todo


def change_todo(session: Session, user: User, todo_id: int, changes: dict) -> Todo:
    """``changes`` may hold text, due, done and owner."""
    require(user, "change to-dos", Permission.TEAM)
    todo = _todo(session, todo_id)
    said = []
    if "text" in changes:
        todo.text = str(changes["text"]).strip()
        said.append("text")
    if "due" in changes:
        todo.due = changes["due"]
        said.append(f"due {todo.due or 'none'}")
    if "owner" in changes:
        todo.owner = _name(str(changes["owner"]), "whose to-do it is")
        said.append(f"now {todo.owner}'s")
    if "done" in changes:
        todo.done_at = (todo.done_at or utcnow()) if changes["done"] else None
        said.append("done" if changes["done"] else "not done")
    audit.log(session, user, "todo.change", "todo", todo.id, f"{todo.owner}: {todo.text} ({', '.join(said)})")
    session.flush()
    return todo


def delete_todo(session: Session, user: User, todo_id: int) -> None:
    require(user, "delete to-dos", Permission.TEAM)
    todo = _todo(session, todo_id)
    todo.deleted_at = utcnow()
    audit.log(session, user, "todo.delete", "todo", todo.id, f"{todo.owner}: {todo.text}")
    session.flush()


def open_by_username(session: Session) -> dict[str, list[Todo]]:
    """The to-dos that still have to be done, under the username of whose they are."""
    still_open = select(Todo).where(Todo.deleted_at.is_(None), Todo.done_at.is_(None)).order_by(Todo.id)
    by_owner: dict[str, list[Todo]] = {}
    for todo in session.scalars(still_open):
        by_owner.setdefault(todo.owner, []).append(todo)
    by_username: dict[str, list[Todo]] = {}
    for owner, theirs in by_owner.items():
        by_username.setdefault(username_for(session, owner), []).extend(theirs)
    return by_username


def hand_on(session: Session, user: User, person: User, to: User) -> None:
    """Someone leaves, and ``to`` takes over what they still had to do. ``user`` decides it."""
    for todo in open_by_username(session).get(person.username, []):
        change_todo(session, user, todo.id, {"owner": _board_of(to)})


def _board_of(user: User) -> str:
    """What Home keeps someone's to-dos under: personKey in frontend/src/app/session.ts."""
    return user.username[:1].upper() + user.username[1:]


def notes(session: Session) -> list[StickyNote]:
    return list(session.scalars(select(StickyNote).where(StickyNote.deleted_at.is_(None)).order_by(StickyNote.id)))


def _place(value: int) -> int:
    if not -BOARD_LIMIT <= value <= BOARD_LIMIT:
        raise BookkeepingError("That place is off the board.")
    return value


def _signed_name(user: User) -> str:
    return (user.display_name or user.username).strip()


def _only_on_own_board(session: Session, user: User, note: StickyNote, action: str) -> None:
    """With real sign-in, only the partner a note is for may move, take on or throw away the notes on their board
    (Jaren's rules on #149). While sign-in is off one login stands for everyone, so nothing is checked."""
    if username_for(session, note.to_name) != user.username:
        raise PermissionDenied(f"Only {note.to_name} can {action} the notes on their board.")


def add_note(
    session: Session,
    user: User,
    to_name: str,
    from_name: str,
    text: str,
    x: int,
    y: int,
    rot: int,
    signed_in: bool = False,
    subject_id: int | None = None,
    handed_from: int | None = None,
) -> StickyNote:
    """Anyone can leave anyone a note. With real sign-in it is from the signed-in partner, whatever the request says."""
    require(user, "write sticky notes", Permission.TEAM)
    if subject_id is not None:
        # A note handed on keeps its subject, also one archived since.
        old = session.get(StickyNote, handed_from) if handed_from is not None else None
        if old is None or old.subject_id != subject_id:
            note_subjects.pickable(session, subject_id)
    note = StickyNote(
        to_name=_name(to_name, "who the note is for"),
        from_name=_signed_name(user) if signed_in else from_name.strip(),
        text=text.strip(),
        x=_place(x),
        y=_place(y),
        rot=max(-15, min(15, rot)),
        subject_id=subject_id,
        created_by_id=user.id,
    )
    session.add(note)
    session.flush()
    audit.log(session, user, "note.add", "sticky_note", note.id, f"for {note.to_name}: {note.text}")
    to = username_for(session, note.to_name)
    if to and to != user.username:
        session.add(
            Notification(
                title=f"{note.from_name or user.display_name or user.username} left you a sticky note",
                body=f'"{note.text}" It is on your board on Home.'[:500],
                screen="home",
                kind=STICKY_NOTE,
                for_username=to,
            )
        )
    return note


def username_for(session: Session, name: str) -> str:
    """The partner Home calls ``name`` ("Lucas"): by username, or else by display name or its first word. Empty if
    none. Usernames go first, because only those are never the same for two people."""
    wanted = name.strip().lower()
    if not wanted:
        return ""
    everyone = session.scalars(select(User).order_by(User.id)).all()
    for found in everyone:
        if found.username.lower() == wanted:
            return found.username
    for found in everyone:
        shown = found.display_name.strip().lower()
        if shown and wanted in (shown, shown.split(" ")[0]):
            return found.username
    return ""


def announce_overdue(session: Session, today: date) -> int:
    """Each to-do still open after its due day goes in everyone's bell once, so the partners can help. Gives back
    how many were new."""
    late = select(Todo).where(
        Todo.deleted_at.is_(None),
        Todo.done_at.is_(None),
        Todo.due.is_not(None),
        Todo.due < today,
        or_(Todo.overdue_told_for.is_(None), Todo.overdue_told_for != Todo.due),
    )
    told = 0
    for todo in session.scalars(late.order_by(Todo.id)):
        todo.overdue_told_for = todo.due
        session.add(
            Notification(
                title=f"{todo.owner}'s to-do is overdue: {todo.text}"[:255],
                body=f"It was due {todo.due:%b} {todo.due.day}.",
                screen="home",
                kind=TODO_OVERDUE,
            )
        )
        told += 1
    session.flush()
    return told


def change_note(session: Session, user: User, note_id: int, changes: dict, signed_in: bool = False) -> StickyNote:
    """``changes`` may hold text, subject_id, and x, y and rot for where it sits."""
    require(user, "change sticky notes", Permission.TEAM)
    note = _note(session, note_id)
    if signed_in:
        _only_on_own_board(session, user, note, "change")
    if "text" in changes:
        note.text = str(changes["text"]).strip()
        audit.log(session, user, "note.change", "sticky_note", note.id, f"for {note.to_name}: {note.text}")
    if "subject_id" in changes and changes["subject_id"] != note.subject_id:
        subject = None if changes["subject_id"] is None else note_subjects.pickable(session, changes["subject_id"])
        note.subject_id = subject.id if subject else None
        said = subject.name if subject else "no subject"
        audit.log(session, user, "note.change", "sticky_note", note.id, f"for {note.to_name}: {said}")
    if "x" in changes:
        note.x = _place(int(changes["x"]))
    if "y" in changes:
        note.y = _place(int(changes["y"]))
    if "rot" in changes:
        note.rot = max(-15, min(15, int(changes["rot"])))
    session.flush()
    return note


def delete_note(session: Session, user: User, note_id: int, signed_in: bool = False) -> None:
    """Thrown away, or taken on as a to-do: with real sign-in only by the partner it is for."""
    require(user, "throw sticky notes away", Permission.TEAM)
    note = _note(session, note_id)
    if signed_in:
        _only_on_own_board(session, user, note, "throw away or take on")
    note.deleted_at = utcnow()
    audit.log(session, user, "note.delete", "sticky_note", note.id, f"for {note.to_name}: {note.text}")
    session.flush()


@dataclass(frozen=True)
class Score:
    owner: str
    early: int
    on_time: int
    late: int
    missed: int


def scoreboard(session: Session, month: str, today: date) -> list[Score]:
    """Per partner, the to-dos due in ``month`` (YYYY-MM): done before the due date, on it, after it, or not done
    and past due. A deleted to-do doesn't count; one without a due date can't be early or late."""
    try:
        year, number = (int(part) for part in month.split("-"))
        first = date(year, number, 1)
    except ValueError as problem:
        raise BookkeepingError("Give the month as YYYY-MM, such as 2026-12.") from problem
    after = date(year + number // 12, number % 12 + 1, 1)
    due_in_month = select(Todo).where(Todo.deleted_at.is_(None), Todo.due >= first, Todo.due < after)
    counts: dict[str, list[int]] = {}
    for todo in session.scalars(due_in_month):
        row = counts.setdefault(todo.owner, [0, 0, 0, 0])
        if todo.done_at is None:
            row[3] += todo.due < today
            continue
        done = business.today(session, as_utc(todo.done_at))  # an evening at home is not tomorrow
        row[0 if done < todo.due else 1 if done == todo.due else 2] += 1
    return [Score(owner, *row) for owner, row in sorted(counts.items())]
