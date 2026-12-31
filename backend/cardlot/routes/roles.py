"""Roles and permissions: /api/roles, and /api/users/{id}/permissions (#437). Only for who may add people."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import BusinessRole, Role, User
from ..permissions import READY_MADE, WORDS, Permission, known, permissions_of
from ..services import roles

router = APIRouter(prefix="/api", tags=["roles"])


class PermissionOut(BaseModel):
    permission: Permission
    words: str


class ReadyMadeOut(BaseModel):
    """``available``: false while CARDLOT can't give it to anyone yet (services/roles.py)."""

    role: Role
    permissions: list[Permission]
    available: bool


class BusinessRoleOut(BaseModel):
    id: int
    name: str
    started_from: Role
    permissions: list[Permission]
    available: bool

    @classmethod
    def of(cls, row: BusinessRole) -> BusinessRoleOut:
        has = known(row.permissions)
        return cls(
            id=row.id,
            name=row.name,
            started_from=row.started_from,
            permissions=_in_order(has),
            available=roles.is_available(has),
        )


class RolesOut(BaseModel):
    """``permissions`` are the lines that can be ticked, in the order to show them."""

    permissions: list[PermissionOut]
    ready_made: list[ReadyMadeOut]
    business_roles: list[BusinessRoleOut]


class BusinessRoleIn(BaseModel):
    name: str
    started_from: Role
    permissions: list[Permission]


class AccessIn(BaseModel):
    """A ready-made ``role`` or a ``business_role_id``, and what is ticked on and off for this person alone."""

    role: Role | None = None
    business_role_id: int | None = None
    added: list[Permission] = []
    removed: list[Permission] = []


class AccessOut(BaseModel):
    """``permissions`` is what it comes to."""

    user_id: int
    role: Role
    business_role_id: int | None
    added: list[Permission]
    removed: list[Permission]
    permissions: list[Permission]

    @classmethod
    def of(cls, person: User) -> AccessOut:
        return cls(
            user_id=person.id,
            role=person.role,
            business_role_id=person.business_role_id,
            added=_in_order(known(person.permissions_added)),
            removed=_in_order(known(person.permissions_removed)),
            permissions=_in_order(permissions_of(person)),
        )


@router.get("/roles")
def list_roles(session: DbSession, _user: CurrentUser) -> RolesOut:
    return RolesOut(
        permissions=[PermissionOut(permission=each, words=words) for each, words in WORDS.items()],
        ready_made=[
            ReadyMadeOut(role=role, permissions=_in_order(has), available=roles.is_available(has))
            for role, has in READY_MADE.items()
        ],
        business_roles=[BusinessRoleOut.of(row) for row in roles.business_roles(session)],
    )


@router.post("/roles", status_code=201)
def add_role(body: BusinessRoleIn, session: DbSession, user: CurrentUser) -> BusinessRoleOut:
    row = roles.save_role(session, user, **body.model_dump())
    session.commit()
    return BusinessRoleOut.of(row)


@router.put("/roles/{role_id}")
def change_role(role_id: int, body: BusinessRoleIn, session: DbSession, user: CurrentUser) -> BusinessRoleOut:
    """Counts at once for everybody who has the role."""
    row = roles.save_role(session, user, role_id=role_id, **body.model_dump())
    session.commit()
    return BusinessRoleOut.of(row)


@router.delete("/roles/{role_id}")
def delete_role(role_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    """Refused while someone has it."""
    roles.delete_role(session, user, role_id)
    session.commit()
    return {"deleted": True}


@router.get("/users/{user_id}/permissions")
def get_access(user_id: int, session: DbSession, _user: CurrentUser) -> AccessOut:
    return AccessOut.of(_person(session, user_id))


@router.put("/users/{user_id}/permissions")
def set_access(user_id: int, body: AccessIn, session: DbSession, user: CurrentUser) -> AccessOut:
    person = roles.set_access(session, user, _person(session, user_id), **body.model_dump())
    session.commit()
    return AccessOut.of(person)


def _person(session: DbSession, user_id: int) -> User:
    person = session.get(User, user_id)
    if person is None:
        raise NotFound("This person has no login here any more. Nothing was changed. Load this page again.")
    return person


def _in_order(permissions: frozenset[Permission]) -> list[Permission]:
    return [each for each in WORDS if each in permissions]
