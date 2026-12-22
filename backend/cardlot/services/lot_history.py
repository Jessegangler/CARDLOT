"""What was split, joined and renamed, and which lot a split one came from. The changes are in lot_changes.py."""

from __future__ import annotations

import json
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import LotChange, LotChangeKind
from .card_names import name_key


@dataclass(frozen=True)
class CameFrom:
    lot: str
    bought_cents: int  # what that lot was bought for, before the split


def lot_changes(session: Session) -> list[LotChange]:
    """Every change that still stands, the oldest first."""
    return list(session.scalars(select(LotChange).order_by(LotChange.id)))


def came_from(session: Session) -> dict[str, CameFrom]:
    """For each lot that was split off, by its ``name_key``: the lot it was part of, under the name it has now."""
    origins: dict[str, CameFrom] = {}
    for change in lot_changes(session):
        old, new = name_key(change.from_lot), name_key(change.to_lot)
        if change.kind == LotChangeKind.SPLIT:
            origins[new] = CameFrom(change.from_lot, json.loads(change.details)["bought_cents"])
            continue
        if old in origins:
            origins.setdefault(new, origins[old])
            if old != new:
                del origins[old]
        origins = {
            lot: CameFrom(change.to_lot, origin.bought_cents) if name_key(origin.lot) == old else origin
            for lot, origin in origins.items()
        }
        if new in origins and name_key(origins[new].lot) == new:
            del origins[new]  # joined with its own origin again
    return origins
