"""Front and back pictures of cards. Stored like receipts: the type is read from the file's first bytes, and the
name on disk is the server's own."""

from __future__ import annotations

import io
import re
import secrets
from dataclasses import dataclass
from pathlib import Path

import pillow_heif
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardPhoto, PhotoSide, User
from ..permissions import Permission, require
from .kept_files import kept_file

PHOTOS_FOLDER = "card-photos"
MAX_PHOTO_BYTES = 12 * 1024 * 1024
JPEG_QUALITY = 92
EXTENSIONS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
NOT_IN_A_NAME = re.compile(r"[^A-Za-z0-9._-]+")
HEIC_BRANDS = {b"heic", b"heix", b"mif1", b"msf1"}


@dataclass(frozen=True)
class PhotoFile:
    data: bytes
    content_type: str


def save_photo(
    session: Session, user: User, card: Card, side: PhotoSide, data: bytes, files_dir: Path | None
) -> CardPhoto:
    """Keep the picture, in place of the one that side had."""
    require(user, "add card photos", Permission.EDIT_CARDS)
    if files_dir is None:
        raise BookkeepingError("This server has no folder for files, so photos cannot be kept.")
    picture = web_picture(data)
    folder = files_dir / PHOTOS_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    # A serial out of a backup someone changed could name another folder (#443).
    serial = NOT_IN_A_NAME.sub("_", card.serial)
    stored_name = f"{serial}-{side.value}-{secrets.token_hex(8)}{EXTENSIONS[picture.content_type]}"
    (folder / stored_name).write_bytes(picture.data)
    photo = photos_of(session, card.id).get(side)
    if photo is None:
        photo = CardPhoto(card_id=card.id, side=side)
        session.add(photo)
    # The replaced file stays on disk: this change may still be rolled back.
    photo.stored_name, photo.content_type = stored_name, picture.content_type
    session.flush()
    audit.log(session, user, "card.photo", "card", card.id, f"{card.serial} {side.value}")
    return photo


def photos_of(session: Session, card_id: int) -> dict[PhotoSide, CardPhoto]:
    return {photo.side: photo for photo in session.scalars(select(CardPhoto).where(CardPhoto.card_id == card_id))}


def photo_path(photo: CardPhoto, files_dir: Path | None) -> Path:
    path = kept_file(files_dir, PHOTOS_FOLDER, photo.stored_name)
    if path is None:
        raise NotFound(f"The {photo.side.value} photo's file is missing. Add the photo again.")
    return path


def read_photo(photo: CardPhoto, files_dir: Path | None) -> PhotoFile:
    return PhotoFile(photo_path(photo, files_dir).read_bytes(), photo.content_type)


def web_picture(data: bytes) -> PhotoFile:
    """The picture as a kind that both browsers and eBay can show. iPhone photos (HEIC) are turned into JPEGs."""
    if len(data) > MAX_PHOTO_BYTES:
        raise BookkeepingError(f"The photo is larger than {MAX_PHOTO_BYTES // (1024 * 1024)} MB.")
    if data.startswith(b"\xff\xd8\xff"):
        return PhotoFile(data, "image/jpeg")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return PhotoFile(data, "image/png")
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return PhotoFile(data, "image/webp")
    if data[4:8] == b"ftyp" and data[8:12] in HEIC_BRANDS:
        return PhotoFile(_heic_to_jpeg(data), "image/jpeg")
    raise BookkeepingError("A card photo must be a JPEG, PNG, WebP or iPhone (HEIC) picture.")


def _heic_to_jpeg(data: bytes) -> bytes:
    jpeg = io.BytesIO()
    try:
        # Opening it also turns the picture the right way up.
        pillow_heif.open_heif(data).to_pillow().convert("RGB").save(jpeg, "JPEG", quality=JPEG_QUALITY)
    except (OSError, ValueError, RuntimeError) as error:
        raise BookkeepingError("That iPhone photo can't be opened. Take it again, or save it as a JPEG.") from error
    return jpeg.getvalue()
