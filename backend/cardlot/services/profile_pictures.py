"""Each person's profile picture (issue 177): kept small and square in the data folder, so backups include it.
The screen shows it in a circle. Card photos' code reads phone pictures, HEIC included."""

from __future__ import annotations

import io
import secrets
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import User
from .card_photos import MAX_PHOTO_BYTES, web_picture

PICTURES_FOLDER = "profile-pictures"
SIDE = 256
JPEG_QUALITY = 85


def save_picture(session: Session, user: User, data: bytes, files_dir: Path | None) -> User:
    """Only ever the signed-in person's own picture. Cropped to a centred square, 256 pixels a side, saved as a new
    JPEG without the photo's hidden data (location, camera, time)."""
    if files_dir is None:
        raise BookkeepingError("This server has no folder for files, so pictures cannot be kept.")
    if len(data) > MAX_PHOTO_BYTES:
        raise BookkeepingError(f"The picture is larger than {MAX_PHOTO_BYTES // (1024 * 1024)} MB.")
    try:
        picture = web_picture(data)
    except BookkeepingError as error:
        raise BookkeepingError("A picture must be a JPEG, PNG, WebP or iPhone (HEIC) photo.") from error
    folder = files_dir / PICTURES_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    stored_name = f"{user.id}-{secrets.token_hex(8)}.jpg"
    (folder / stored_name).write_bytes(_small_square(picture.data))
    # The old file stays on disk: this change may still be rolled back.
    user.picture_name = stored_name
    audit.log(session, user, "user.picture", "user", user.id, "new picture")
    return user


def remove_picture(session: Session, user: User) -> User:
    if user.picture_name:
        user.picture_name = None
        audit.log(session, user, "user.picture", "user", user.id, "picture removed")
    return user


def picture_path(user: User, files_dir: Path | None) -> Path:
    path = files_dir / PICTURES_FOLDER / user.picture_name if files_dir and user.picture_name else None
    if path is None or not path.is_file():
        raise NotFound(f"{user.display_name or user.username} has no picture.")
    return path


def _small_square(data: bytes) -> bytes:
    try:
        with Image.open(io.BytesIO(data)) as opened:
            upright = ImageOps.exif_transpose(opened).convert("RGB")
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError) as error:
        raise BookkeepingError("That picture can't be opened. Try another one.") from error
    # Only the pixels go into a brand-new image, so none of the original's metadata can come along.
    square = Image.new("RGB", (SIDE, SIDE))
    square.paste(ImageOps.fit(upright, (SIDE, SIDE), Image.Resampling.LANCZOS))
    out = io.BytesIO()
    square.save(out, "JPEG", quality=JPEG_QUALITY)
    return out.getvalue()
