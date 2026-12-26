"""Who has a board on Home, and in which color (#439): the owners, and everyone with a login who may change to-dos.

Notes and to-dos are saved under a person's ``id``: their username with a capital first letter, or an owner's key when
they have no login. A name can change, and two people may have the same one. The screens work the id out the same way
(app/session.ts, lib/owners.ts).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, NotFound
from ..models import BoardPerson, Owner, StickyNote, Todo, User
from ..permissions import Permission, may, require
from . import auth, business, owner_accounts, owners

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
    active: bool  # False: nothing new is given to them, and the board is only there for what is still open on it


def id_of(user: User) -> str:
    return _capital(user.username)


def name_of(session: Session, person_id: str) -> str:
    """The name to show for an id. One that is nobody's is shown as it was saved."""
    return _names(session).get(person_id, person_id)


def owners_without_login(session: Session) -> set[str]:
    """The keys of the owners no login is linked to, also of who left."""
    return {owner.key.lower() for owner in owner_accounts.all_owners(session) if owner.user is None}


def members(session: Session) -> list[Member]:
    """The boards on Home: the owners first, then by when a login was made."""
    logins = {id_of(user): user for user in session.scalars(select(User).order_by(User.id))}
    owners_now = _owners_now(session)
    owner_ids = [_owner_id(owner) for owner in owners_now]
    # An owner without a login has a board too: someone else at the counter keeps it up for them. Also when a login
    # that isn't linked to them has their key as its username, and is switched off.
    active = {_owner_id(owner) for owner in owners_now if owner.user is None}
    active |= {each for each, user in logins.items() if may(user, Permission.TEAM) and not auth.why_shut(session, user)}
    # Signed in by itself while sign-in is off: a person only when alone.
    stand_in = _capital(auth.DEFAULT_USERNAME)
    if stand_in in active and stand_in not in owner_ids and len(active) > 1 and not logins[stand_in].password_hash:
        active.remove(stand_in)
    in_use = _boards_in_use(session, logins)
    shown = [each for each in dict.fromkeys([*owner_ids, *logins, *sorted(in_use)]) if each in active | in_use]
    picked = {row.person_id: row.color for row in session.scalars(select(BoardPerson))}
    names = _names(session)
    return [
        Member(each, names.get(each, each), color, each in active)
        for each, color in zip(shown, _colors(shown, picked), strict=True)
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


def _owners_now(session: Session) -> list[Owner]:
    now = owners.shares_on(session, business.today(session))
    return [owner for owner in owner_accounts.all_owners(session) if owner.id in now]


def _owner_id(owner: Owner) -> str:
    return id_of(owner.user) if owner.user else _capital(owner.key)


def _names(session: Session) -> dict[str, str]:
    """The name of everyone who has or had a login or a share. People with the same name get their id behind it, so a
    list to pick from never leaves you guessing."""
    names = {
        id_of(user): _capital(user.display_name.strip() or user.username) for user in session.scalars(select(User))
    }
    names |= {_owner_id(owner): owner.name for owner in owner_accounts.all_owners(session)}
    same = Counter(name.casefold() for name in names.values())
    return {each: f"{name} ({each})" if same[name.casefold()] > 1 else name for each, name in names.items()}


def _boards_in_use(session: Session, logins: dict[str, User]) -> set[str]:
    """Whose board stays, so that nothing open drops out of sight. Of someone whose login is shut that is only their
    to-dos: nobody else can throw away their notes, so those would keep the board for ever."""
    open_todos = select(Todo.owner).where(Todo.deleted_at.is_(None), Todo.done_at.is_(None))
    notes = select(StickyNote.to_name).where(StickyNote.deleted_at.is_(None))
    with_notes = {
        each
        for each in session.scalars(notes.distinct())
        if each not in logins or not auth.why_shut(session, logins[each])
    }
    return set(session.scalars(open_todos.distinct())) | with_notes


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
