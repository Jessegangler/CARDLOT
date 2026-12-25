"""The signed-in person's own unfinished New Purchase (#518): /api/purchase-draft. Nobody else's can be asked for."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..models import PurchaseDraft, as_utc
from ..services import purchase_drafts

router = APIRouter(prefix="/api/purchase-draft", tags=["inventory"])


class DraftIn(BaseModel):
    client_id: str = Field(min_length=8, max_length=60)
    content: dict[str, Any]


class KeepIn(DraftIn):
    # The person was warned that its entry was deleted, and chose to enter it again.
    enter_again: bool = False


class DraftOut(DraftIn):
    saved_at: datetime
    # The purchase itself was saved, and only its receipt or pictures may be missing.
    was_saved: bool
    # The entry it was saved as, or None once somebody deleted that.
    entry_id: int | None

    @classmethod
    def of(cls, session: Session, draft: PurchaseDraft) -> DraftOut:
        return cls(
            client_id=draft.client_id,
            content=json.loads(draft.content),
            saved_at=as_utc(draft.updated_at),
            was_saved=draft.was_saved,
            entry_id=purchase_drafts.entry_made(session, draft.client_id),
        )


@router.get("")
def my_draft(session: DbSession, user: CurrentUser) -> DraftOut | None:
    draft = purchase_drafts.draft_of(session, user)
    return DraftOut.of(session, draft) if draft else None


@router.put("")
def keep_draft(body: KeepIn, session: DbSession, user: CurrentUser) -> dict[str, datetime]:
    draft = purchase_drafts.keep(session, user, body.client_id, body.content, body.enter_again)
    session.commit()
    return {"saved_at": as_utc(draft.updated_at)}


@router.delete("/{client_id}")
def drop_draft(client_id: str, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    purchase_drafts.drop(session, user, client_id)
    session.commit()
    return {"deleted": True}
