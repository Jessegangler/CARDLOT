"""What the bell shows: /api/notifications. See services/notifications.py."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..services import notifications

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


class NotificationOut(BaseModel):
    id: int
    created_at: datetime
    title: str
    body: str
    screen: str
    account_id: int | None
    read: bool
    kind: str = ""


class MarkIn(BaseModel):
    notification_ids: list[int]
    read: bool


@router.get("")
def list_notifications(session: DbSession, user: CurrentUser) -> list[NotificationOut]:
    return [
        NotificationOut(
            id=notification.id,
            created_at=notification.created_at,
            title=notification.title,
            body=notification.body,
            screen=notification.screen,
            account_id=notification.account_id,
            read=read,
            kind=notification.kind,
        )
        for notification, read in notifications.latest(session, user)
    ]


@router.post("/read")
def mark(body: MarkIn, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    notifications.mark(session, user, body.notification_ids, body.read)
    session.commit()
    return {"saved": True}
