"""Search from anywhere: GET /api/search?q= (issue 148)."""

from __future__ import annotations

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..services.global_search import search_everything

router = APIRouter(prefix="/api/search", tags=["search"])


class FoundOut(BaseModel):
    """``card_id``, ``entry_id`` or ``payout_id`` says what clicking the result opens."""

    kind: str
    title: str
    detail: str
    card_id: int | None
    entry_id: int | None
    payout_id: int | None


class GroupOut(BaseModel):
    """``total`` counts every match of the kind; ``results`` holds the first few."""

    kind: str
    total: int
    results: list[FoundOut]


class SearchOut(BaseModel):
    query: str
    groups: list[GroupOut]


@router.get("")
def search(session: DbSession, _user: CurrentUser, q: Annotated[str, Query(max_length=120)] = "") -> SearchOut:
    """Every signed-in person may see every kind here: partners work on all of them and the accountant reads them
    all. A kind someone may not see would be left out here, on the server."""
    groups = [GroupOut.model_validate(asdict(group)) for group in search_everything(session, q)]
    return SearchOut(query=" ".join(q.split()), groups=groups)
