"""The business's logo (#428): kept small in the data folder, so backups include it."""

from __future__ import annotations

import io
import secrets
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import BusinessProfile, User
from ..permissions import Permission, require
from . import business

LOGO_FOLDER = "business-logo"
MAX_LOGO_BYTES = 5 * 1024 * 1024
LONGEST_SIDE = 600
FORMATS = ("PNG", "JPEG", "WEBP")


def save_logo(session: Session, user: User | None, data: bytes, files_dir: Path | None) -> BusinessProfile:
    """Saved as a new PNG, so a see-through background stays and none of the file's hidden data comes along."""
    require(user, "change the logo", Permission.BUSINESS)
    if files_dir is None:
        raise BookkeepingError("This server has no folder for files, so a logo cannot be kept.")
    if len(data) > MAX_LOGO_BYTES:
        raise BookkeepingError(f"The logo is larger than {MAX_LOGO_BYTES // (1024 * 1024)} MB.")
    png = _small_png(data)
    folder = files_dir / LOGO_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    stored_name = f"{secrets.token_hex(8)}.png"
    (folder / stored_name).write_bytes(png)
    # The old file stays on disk: this change may still be rolled back.
    return _point_at(session, user, stored_name, "new logo")


def remove_logo(session: Session, user: User | None) -> BusinessProfile:
    require(user, "change the logo", Permission.BUSINESS)
    return _point_at(session, user, "", "logo removed")


def logo_path(session: Session, files_dir: Path | None) -> Path:
    name = business.profile(session).logo_name
    path = files_dir / LOGO_FOLDER / name if files_dir and name else None
    if path is None or not path.is_file():
        raise NotFound("There is no logo.")
    return path


def _point_at(session: Session, user: User, stored_name: str, what: str) -> BusinessProfile:
    row = business.profile(session)
    row.logo_name = stored_name
    session.add(row)
    session.flush()
    audit.log(session, user, "business.save", "business", business.ROW_ID, what)
    return row


def _small_png(data: bytes) -> bytes:
    try:
        with Image.open(io.BytesIO(data), formats=FORMATS) as opened:
            picture = ImageOps.exif_transpose(opened).convert("RGBA")
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError) as error:
        raise BookkeepingError("A logo must be a PNG, JPEG or WebP picture.") from error
    picture.thumbnail((LONGEST_SIDE, LONGEST_SIDE), Image.Resampling.LANCZOS)
    # Only the pixels go into a brand-new image, so none of the original's metadata can come along.
    clean = Image.new("RGBA", picture.size)
    clean.paste(picture)
    out = io.BytesIO()
    clean.save(out, "PNG")
    return out.getvalue()
