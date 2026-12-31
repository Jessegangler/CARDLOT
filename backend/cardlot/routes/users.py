"""The people who use CARDLOT: /api/users/... (Settings › Account, Users and roles, and Notifications, #146)."""

from __future__ import annotations

from fastapi import APIRouter, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import Role, User
from ..services import auth, notifications, profile_pictures, roles, view_settings
from ..services.card_photos import MAX_PHOTO_BYTES
from .auth import UserOut

router = APIRouter(prefix="/api/users", tags=["users"])


class MeIn(BaseModel):
    display_name: str


class RoleIn(BaseModel):
    role: Role


class KindOut(BaseModel):
    """``locked``: a warning nobody may switch off."""

    kind: str
    label: str
    shown: bool
    locked: bool


class KindIn(BaseModel):
    kind: str
    shown: bool


class NotificationSettingsOut(BaseModel):
    kinds: list[KindOut]


class NotificationSettingsIn(BaseModel):
    kinds: list[KindIn]


@router.get("")
def list_users(session: DbSession, _user: CurrentUser) -> list[UserOut]:
    """Everyone whose login works. Never a password hash. Who was switched off is in /api/people."""
    working = select(User).where(User.switched_off_at.is_(None))
    return [UserOut.of(person) for person in session.scalars(working.order_by(User.username))]


@router.get("/me/views/{view}")
def get_view_settings(view: str, user: CurrentUser, session: DbSession) -> dict:
    """How this person set up a screen, or ``{}`` when they never changed it."""
    return view_settings.load(session, user, view)


@router.put("/me/views/{view}")
def save_view_settings(view: str, body: dict, user: CurrentUser, session: DbSession) -> dict:
    """Replaces this person's own settings for a screen. Everyone may, the accountant too: no business data."""
    view_settings.save(session, user, view, body)
    session.commit()
    return body


@router.patch("/me")
def update_me(body: MeIn, user: CurrentUser, session: DbSession) -> UserOut:
    """Settings › Account: change the name the app shows for you."""
    auth.rename(session, user, body.display_name)
    session.commit()
    return UserOut.of(user)


@router.put("/me/picture")
async def save_my_picture(file: UploadFile, request: Request, session: DbSession, user: CurrentUser) -> UserOut:
    """Your own picture only: there is no way to send one for someone else. JPEG, PNG, WebP or HEIC, up to 12 MB."""
    data = await file.read(MAX_PHOTO_BYTES + 1)
    profile_pictures.save_picture(session, user, data, request.app.state.files_dir)
    session.commit()
    return UserOut.of(user)


@router.delete("/me/picture")
def remove_my_picture(session: DbSession, user: CurrentUser) -> UserOut:
    profile_pictures.remove_picture(session, user)
    session.commit()
    return UserOut.of(user)


@router.get("/{user_id}/picture")
def get_picture(user_id: int, request: Request, session: DbSession, _user: CurrentUser) -> FileResponse:
    """For signed-in people only."""
    person = session.get(User, user_id)
    if person is None:
        raise NotFound("This person has no login here any more. Nothing was changed. Load this page again.")
    return FileResponse(profile_pictures.picture_path(person, request.app.state.files_dir), media_type="image/jpeg")


@router.get("/me/notification-settings")
def get_notification_settings(session: DbSession, user: CurrentUser) -> NotificationSettingsOut:
    return _settings_out(session, user)


@router.put("/me/notification-settings")
def put_notification_settings(
    body: NotificationSettingsIn, session: DbSession, user: CurrentUser
) -> NotificationSettingsOut:
    """Only the caller's own settings change. Hidden notices stay saved, so switching a kind back on shows them."""
    notifications.save_settings(session, user, {item.kind: item.shown for item in body.kinds})
    session.commit()
    return _settings_out(session, user)


@router.patch("/{user_id}")
def change_role(user_id: int, body: RoleIn, session: DbSession, user: CurrentUser) -> UserOut:
    """Settings › Users and roles: a ready-made role. The rules are in services/roles.py."""
    person = session.get(User, user_id)
    if person is None:
        raise NotFound("This person has no login here any more. Nothing was changed. Load this page again.")
    roles.set_role(session, user, person, body.role)
    session.commit()
    return UserOut.of(person)


def _settings_out(session: Session, user: User) -> NotificationSettingsOut:
    kinds = notifications.settings(session, user)
    return NotificationSettingsOut(
        kinds=[KindOut(kind=kind, label=label, shown=shown, locked=locked) for kind, label, shown, locked in kinds]
    )
