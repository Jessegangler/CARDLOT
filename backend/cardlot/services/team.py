"""Who has a board on Home, and in which color (#439): everyone with a login who may change to-dos.

Notes and to-dos are saved under a person's ``id``: their username with a capital first letter. It is never shown, so
two people may have the same name, and a name can change. The screens work it out the same way (app/session.ts).
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, NotFound
from ..models import BoardPerson, StickyNote, Todo, User
from ..permissions import Permission, may, require
from .auth import DEFAULT_USERNAME

# Readable on white, and as a background under white letters. Given out in this order until someone picks their own.
COLORS = (
    "#d7263d",
    "#1f4fd1",
    "#1f9d55",
    "#8a3ffc",
    "#b45309",
    "#0e7490",
    "#be185d",
    "#4d7c0f",
    "#6b4226",
    "#475569",
    "#a21caf",
    "#0f766e",
)


@dataclass(frozen=True)
class Member:
    id: str
    name: str
    color: str


def id_of(user: User) -> str:
    return _capital(user.username)


def name_of(session: Session, person_id: str) -> str:
    """The name to show for an id. One without a login is shown as it was saved."""
    for user in session.scalars(select(User)):
        if id_of(user) == person_id:
            return _shown_name(user)
    return person_id


def members(session: Session) -> list[Member]:
    """The boards on Home: first the ones from before they followed the logins, then by when a login was made."""
    rows = {row.person_id: row for row in session.scalars(select(BoardPerson))}
    logins = {id_of(user): user for user in session.scalars(select(User).order_by(User.id))}
    kept = sorted((row for row in rows.values() if row.position is not None), key=lambda row: row.position or 0)
    in_use = _boards_in_use(session)
    ids = [*(row.person_id for row in kept), *logins, *sorted(in_use)]
    shown = [
        each
        for each in dict.fromkeys(ids)
        # A board with something on it stays, so nobody's open to-dos drop out of sight when their role changes.
        if each in in_use or each not in logins or may(logins[each], Permission.TEAM)
    ]
    stand_in = _capital(DEFAULT_USERNAME)  # signed in by itself while sign-in is off: a person only when alone
    if len(shown) > 1 and stand_in in shown and stand_in not in in_use and not logins[stand_in].password_hash:
        shown.remove(stand_in)
    colors = _colors(shown, {row.person_id: row.color for row in rows.values() if row.color})
    return [
        Member(each, _shown_name(logins[each]) if each in logins else each, color)
        for each, color in zip(shown, colors, strict=True)
    ]


def change_color(session: Session, actor: User, person_id: str, color: str) -> None:
    """Your own color. Who may change people may do it for anyone, also for a board without a login."""
    if person_id != id_of(actor):
        require(actor, "change someone else's color", Permission.PEOPLE)
    if color not in COLORS:
        raise BookkeepingError("Pick one of the colors.")
    if person_id not in {member.id for member in members(session)}:
        raise NotFound("There is no such board on Home.")
    row = session.get(BoardPerson, person_id) or BoardPerson(person_id=person_id)
    row.color = color
    session.add(row)
    session.flush()


def _boards_in_use(session: Session) -> set[str]:
    open_todos = select(Todo.owner).where(Todo.deleted_at.is_(None), Todo.done_at.is_(None))
    notes = select(StickyNote.to_name).where(StickyNote.deleted_at.is_(None))
    return set(session.scalars(open_todos.distinct())) | set(session.scalars(notes.distinct()))


def _colors(ids: list[str], picked: dict[str, str]) -> list[str]:
    """Everyone's picked color, and for the others the one of their place. Only who loses that one to somebody's pick
    gets another, so the rest keep theirs. With more people than colors they repeat."""
    usual = {each: COLORS[place % len(COLORS)] for place, each in enumerate(ids) if each not in picked}
    taken = {picked[each] for each in ids if each in picked}
    free = [color for color in COLORS if color not in taken and color not in usual.values()]
    colors = []
    for each in ids:
        color = picked.get(each) or usual[each]
        if each not in picked and color in taken and free:
            color = free.pop(0)
        colors.append(color)
    return colors


def _capital(name: str) -> str:
    return name[:1].upper() + name[1:]


def _shown_name(user: User) -> str:
    return _capital(user.display_name.strip() or user.username)
