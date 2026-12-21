"""Append-only audit log (B0: every change is in the audit log: who, what, when)."""

from __future__ import annotations

from sqlalchemy.orm import Session

from .models import AuditLog, User


def log(
    session: Session, user: User | None, action: str, object_type: str = "", object_id: object = "", detail: str = ""
) -> None:
    session.add(
        AuditLog(
            user_id=user.id if user else None,
            username=user.username if user else "system",
            action=action,
            object_type=object_type,
            object_id=str(object_id or ""),
            detail=detail,
        )
    )
