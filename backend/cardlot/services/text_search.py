"""Text search shared by the list endpoints."""

from __future__ import annotations

from sqlalchemy import ColumnElement, case, or_
from sqlalchemy.orm import InstrumentedAttribute

LIKE_ESCAPE = "\\"


def contains_text(text: str, *columns: InstrumentedAttribute[str]) -> ColumnElement[bool]:
    """Any of ``columns`` contains ``text``, ignoring case. % and _ in the text are matched literally."""
    pattern = f"%{_escaped(text)}%"
    return or_(*(column.ilike(pattern, escape=LIKE_ESCAPE) for column in columns))


def match_rank(text: str, column: InstrumentedAttribute[str]) -> ColumnElement[int]:
    """For sorting matches best first: 0 if ``column`` starts with ``text``, 1 if one of its words does, else 2."""
    escaped = _escaped(text)
    return case(
        (column.ilike(f"{escaped}%", escape=LIKE_ESCAPE), 0),
        (column.ilike(f"% {escaped}%", escape=LIKE_ESCAPE), 1),
        else_=2,
    )


def _escaped(text: str) -> str:
    return text.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2).replace("%", LIKE_ESCAPE + "%").replace("_", LIKE_ESCAPE + "_")
