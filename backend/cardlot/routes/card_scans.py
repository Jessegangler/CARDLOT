"""Scan card on the add-inventory forms: POST /api/inventory/card-scans reads a scan and saves nothing."""

from __future__ import annotations

from fastapi import APIRouter, Request, UploadFile

from ..card_reader import CardReading, Scan
from ..deps import CurrentUser
from ..errors import BookkeepingError
from ..services.card_photos import detect_type
from ..services.ledger import require_writer

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

# The screen shrinks scans before it sends them, so a bigger one did not come from there.
MAX_SCAN_BYTES = 3 * 1024 * 1024


@router.post("/card-scans")
def read_card_scan(
    request: Request, user: CurrentUser, front: UploadFile, back: UploadFile | None = None
) -> CardReading:
    """The card's details as far as the pictures (JPEG, PNG or WebP) show them, for the form to fill in. ``unsure``
    names the fields to check."""
    require_writer(user, "scan cards")
    reader = request.app.state.card_reader
    if reader is None:
        raise BookkeepingError(
            "Reading scans is not switched on yet, so fill in the card by hand. The picture is kept."
        )
    return reader.read([_scan(picture) for picture in (front, back) if picture is not None])


def _scan(picture: UploadFile) -> Scan:
    data = picture.file.read(MAX_SCAN_BYTES + 1)
    if len(data) > MAX_SCAN_BYTES:
        raise BookkeepingError(f"The scan is larger than {MAX_SCAN_BYTES // (1024 * 1024)} MB.")
    content_type, _extension = detect_type(data)
    return Scan(data, content_type)
