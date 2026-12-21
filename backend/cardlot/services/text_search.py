"""Text search shared by the list endpoints."""

from __future__ import annotations

from sqlalchemy import ColumnElement, or_
from sqlalchemy.orm import InstrumentedAttribute

LIKE_ESCAPE = "\\"


def contains_text(text: str, *columns: InstrumentedAttribute[str]) -> ColumnElement[bool]:
    """Any of ``columns`` contains ``text``, ignoring case. % and _ in the text are matched literally."""
    escaped = text.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2).replace("%", LIKE_ESCAPE + "%").replace("_", LIKE_ESCAPE + "_")
    pattern = f"%{escaped}%"
    return or_(*(column.ilike(pattern, escape=LIKE_ESCAPE) for column in columns))
