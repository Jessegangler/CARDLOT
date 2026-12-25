"""A New Purchase that is half typed, kept on the server for the person typing it (#518). After a refresh or a lost tab
they go on with it. Nothing here touches the books or the cards."""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import PurchaseDraft, PurchaseForm, User
from .ledger import require_writer

MAX_CONTENT_CHARS = 1_000_000  # about a thousand cards


def draft_of(session: Session, user: User) -> PurchaseDraft | None:
    return session.get(PurchaseDraft, user.id)


def entry_made(session: Session, client_id: str) -> int | None:
    """The entry the form was already saved as, or None."""
    return session.scalars(select(PurchaseForm.entry_id).where(PurchaseForm.client_id == client_id)).first()


def keep(session: Session, user: User, client_id: str, content: dict[str, Any]) -> PurchaseDraft:
    require_writer(user, "keep an unfinished purchase")
    text = json.dumps(content)
    if len(text) > MAX_CONTENT_CHARS:
        raise BookkeepingError("This is too much for one purchase. Split it in two.")
    if entry_made(session, client_id) is not None:
        # Also one that was typed just before the save, but arrived later.
        raise BookkeepingError("This purchase was already saved. Close it and press Add new inventory to see it.")
    draft = draft_of(session, user)
    if draft is None:
        draft = PurchaseDraft(user_id=user.id, client_id=client_id)
        session.add(draft)
    elif draft.client_id != client_id:
        raise BookkeepingError("You have another unfinished purchase. Press Add new inventory to resume or discard it.")
    draft.content = text
    session.flush()
    return draft


def drop(session: Session, user: User, client_id: str) -> None:
    """Saved with everything that belongs to it, or discarded."""
    draft = draft_of(session, user)
    if draft is not None and draft.client_id == client_id:
        session.delete(draft)
        session.flush()
