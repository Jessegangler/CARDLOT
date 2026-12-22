"""Vendor and buyer names for the forms' suggestions: /api/names. See services/known_names.py."""

from __future__ import annotations

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Query

from ..deps import CurrentUser, DbSession
from ..services.known_names import NameKind, matching_names

router = APIRouter(prefix="/api/names", tags=["names"])

MAX_NAME_SUGGESTIONS = 8


@router.get("/suggestions")
def suggest_names(
    session: DbSession,
    _user: CurrentUser,
    kind: NameKind,
    search: Annotated[str, Query(max_length=160)] = "",
) -> list[dict]:
    """The vendors or buyers used before that best match what has been typed so far: ``[{name, times_used}]``."""
    return [asdict(known) for known in matching_names(session, kind, search, MAX_NAME_SUGGESTIONS)]
