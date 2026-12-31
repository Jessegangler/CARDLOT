"""Vendors, buyers, partners and the accountant: /api/bookkeeping/contacts (flowchart B9 A).

Entries and lines point at a contact by ``contact_id``; these endpoints are where the screens find or add one.
Contacts are never deleted, because posted entries keep pointing at them.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Contact, ContactKind
from ..permissions import Permission, require
from ..services.text_search import contains_text

router = APIRouter(prefix="/api/bookkeeping/contacts", tags=["contacts"])


class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    kind: ContactKind = ContactKind.OTHER
    state: str = Field(default="", max_length=2, description="Two-letter state, e.g. MI. Drives sales tax.")
    accepts_resale_certificate: bool = False


class ContactOut(ContactIn):
    id: int

    @classmethod
    def of(cls, contact: Contact) -> ContactOut:
        return cls(
            id=contact.id,
            name=contact.name,
            kind=contact.kind,
            state=contact.state,
            accepts_resale_certificate=contact.accepts_resale_certificate,
        )


@router.get("")
def list_contacts(
    session: DbSession,
    _user: CurrentUser,
    kind: ContactKind | None = None,
    search: Annotated[str, Query(max_length=160)] = "",
) -> list[ContactOut]:
    """Contacts by name. ``kind`` narrows to vendors, buyers, partners or other; ``search`` matches the name."""
    query = select(Contact).order_by(Contact.name)
    if kind:
        query = query.where(Contact.kind == kind)
    if search.strip():
        query = query.where(contains_text(search.strip(), Contact.name))
    return [ContactOut.of(contact) for contact in session.scalars(query)]


@router.post("", status_code=201)
def create_contact(body: ContactIn, session: DbSession, user: CurrentUser) -> ContactOut:
    require(user, "add contacts", Permission.KEEP_BOOKS)
    contact = Contact(**_cleaned(body))
    session.add(contact)
    session.commit()
    return ContactOut.of(contact)


@router.put("/{contact_id}")
def update_contact(contact_id: int, body: ContactIn, session: DbSession, user: CurrentUser) -> ContactOut:
    require(user, "edit contacts", Permission.KEEP_BOOKS)
    contact = session.get(Contact, contact_id)
    if contact is None:
        raise NotFound("This contact isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    for field, value in _cleaned(body).items():
        setattr(contact, field, value)
    session.commit()
    return ContactOut.of(contact)


def _cleaned(body: ContactIn) -> dict:
    return body.model_dump() | {"name": body.name.strip(), "state": body.state.strip().upper()}
