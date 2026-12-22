"""Front and back pictures of cards. Stored like receipts: the type is read from the file's first bytes, and the
name on disk is the server's own."""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardPhoto, PhotoSide, User
from .ledger import require_writer

PHOTOS_FOLDER = "card-photos"
MAX_PHOTO_BYTES = 12 * 1024 * 1024


@dataclass(frozen=True)
class PhotoFile:
    data: bytes
    content_type: str


def save_photo(
    session: Session, user: User, card: Card, side: PhotoSide, data: bytes, files_dir: Path | None
) -> CardPhoto:
    """Keep the picture, in place of the one that side had."""
    require_writer(user, "add card photos")
    if files_dir is None:
        raise BookkeepingError("This server has no folder for files, so photos cannot be kept.")
    if len(data) > MAX_PHOTO_BYTES:
        raise BookkeepingError(f"The photo is larger than {MAX_PHOTO_BYTES // (1024 * 1024)} MB.")
    content_type, extension = detect_type(data)
    folder = files_dir / PHOTOS_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    stored_name = f"{card.serial}-{side.value}-{secrets.token_hex(8)}{extension}"
    (folder / stored_name).write_bytes(data)
    photo = photos_of(session, card.id).get(side)
    if photo is None:
        photo = CardPhoto(card_id=card.id, side=side)
        session.add(photo)
    # The replaced file stays on disk: this change may still be rolled back.
    photo.stored_name, photo.content_type = stored_name, content_type
    session.flush()
    audit.log(session, user, "card.photo", "card", card.id, f"{card.serial} {side.value}")
    return photo


def photos_of(session: Session, card_id: int) -> dict[PhotoSide, CardPhoto]:
    return {photo.side: photo for photo in session.scalars(select(CardPhoto).where(CardPhoto.card_id == card_id))}


def photo_path(photo: CardPhoto, files_dir: Path | None) -> Path:
    path = files_dir / PHOTOS_FOLDER / photo.stored_name if files_dir else None
    if path is None or not path.is_file():
        raise NotFound(f"The {photo.side.value} photo's file is missing. Add the photo again.")
    return path


def read_photo(photo: CardPhoto, files_dir: Path | None) -> PhotoFile:
    return PhotoFile(photo_path(photo, files_dir).read_bytes(), photo.content_type)


def detect_type(data: bytes) -> tuple[str, str]:
    """Only kinds that both browsers and eBay can show."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    raise BookkeepingError("A card photo must be a JPEG, PNG or WebP picture.")
