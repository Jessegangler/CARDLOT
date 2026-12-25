"""A New Purchase that is half typed, kept on the server for the person typing it (#518). After a refresh or a lost tab
they go on with it. Nothing here touches the books or the cards."""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db import start_transaction
from ..errors import BookkeepingError
from ..models import PurchaseDraft, PurchaseForm, User
from ..permissions import Permission, require

MAX_CONTENT_CHARS = 1_000_000  # about a thousand cards


def draft_of(session: Session, user: User) -> PurchaseDraft | None:
    draft = session.get(PurchaseDraft, user.id)
    return draft if draft and draft.content else None


def entry_made(session: Session, client_id: str) -> int | None:
    """The entry the form was saved as, while that is still in the books."""
    return session.scalars(select(PurchaseForm.entry_id).where(PurchaseForm.client_id == client_id)).first()


def keep(
    session: Session, user: User, client_id: str, content: dict[str, Any], enter_again: bool = False
) -> PurchaseDraft:
    """``enter_again``: the person was warned that it was saved and its entry deleted, and wants it anyway."""
    require(user, "keep an unfinished purchase", Permission.BUY)
    text = json.dumps(content)
    if len(text) > MAX_CONTENT_CHARS:
        raise BookkeepingError("This is too much for one purchase. Split it in two.")
    start_transaction(session)  # Two at the same moment: the second waits, and finds the first one's draft.
    if (
        entry_made(session, client_id) is not None
    ):  # Whatever the row says: this can be the form's first autosave, late.
        raise BookkeepingError("This purchase was already saved. Close it and press Add new inventory to see it.")
    draft = session.get(PurchaseDraft, user.id, populate_existing=True)
    if draft is None:
        draft = PurchaseDraft(user_id=user.id, client_id=client_id)
        session.add(draft)
    elif draft.client_id == client_id:
        if not draft.content:
            raise BookkeepingError("This purchase was already saved or discarded, so it isn't kept any more.")
        if draft.was_saved and not enter_again:
            raise BookkeepingError(
                "This purchase was saved, and then its entry was deleted in the books. Close it and press Add new "
                "inventory to choose what to do."
            )
    elif draft.content:
        raise BookkeepingError("You have another unfinished purchase. Press Add new inventory to resume or discard it.")
    draft.client_id, draft.content, draft.was_saved = client_id, text, False
    session.flush()
    return draft


def mark_saved(session: Session, client_id: str) -> None:
    """The purchase is in the books. The draft stays until its receipt is in too."""
    session.execute(update(PurchaseDraft).where(PurchaseDraft.client_id == client_id).values(was_saved=True))


def drop(session: Session, user: User, client_id: str) -> None:
    """Saved with everything that belongs to it, or discarded."""
    draft = draft_of(session, user)
    if draft is not None and draft.client_id == client_id:
        draft.content = ""
        session.flush()
