"""Splitting, joining and renaming lots: /api/inventory/lots. See services/lot_changes.py."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..models import LotChange
from ..services import lot_changes, lot_history

router = APIRouter(prefix="/api/inventory/lots", tags=["lots"])


class LotChangeOut(BaseModel):
    id: int
    kind: str
    from_lot: str
    to_lot: str
    created_at: datetime

    @classmethod
    def of(cls, change: LotChange) -> LotChangeOut:
        return cls(
            id=change.id,
            kind=change.kind.value,
            from_lot=change.from_lot,
            to_lot=change.to_lot,
            created_at=change.created_at,
        )


class SplitIn(BaseModel):
    lot: str = Field(max_length=120)
    new_lot: str = Field(max_length=120)
    card_ids: list[int]
    low_value_cost_cents: int = 0
    low_value_cards: int | None = None


class RenameIn(BaseModel):
    lot: str = Field(max_length=120)
    new_name: str = Field(max_length=120)


class JoinIn(BaseModel):
    lot: str = Field(max_length=120)
    into: str = Field(max_length=120)


@router.get("/changes")
def list_changes(session: DbSession, _user: CurrentUser) -> list[LotChangeOut]:
    """Every split, join and rename that was not undone, the newest first."""
    return [LotChangeOut.of(change) for change in reversed(lot_history.lot_changes(session))]


@router.post("/split", status_code=201)
def split(body: SplitIn, session: DbSession, user: CurrentUser) -> LotChangeOut:
    change = lot_changes.split_lot(
        session,
        user,
        lot=body.lot,
        new_lot=body.new_lot,
        card_ids=body.card_ids,
        low_value_cost_cents=body.low_value_cost_cents,
        low_value_cards=body.low_value_cards,
    )
    session.commit()
    return LotChangeOut.of(change)


@router.post("/rename", status_code=201)
def rename(body: RenameIn, session: DbSession, user: CurrentUser) -> LotChangeOut:
    change = lot_changes.rename_lot(session, user, lot=body.lot, new_name=body.new_name)
    session.commit()
    return LotChangeOut.of(change)


@router.post("/join", status_code=201)
def join(body: JoinIn, session: DbSession, user: CurrentUser) -> LotChangeOut:
    change = lot_changes.join_lots(session, user, lot=body.lot, into=body.into)
    session.commit()
    return LotChangeOut.of(change)


@router.delete("/changes/{change_id}")
def undo(change_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    lot_changes.undo_change(session, user, change_id)
    session.commit()
    return {"undone": True}
