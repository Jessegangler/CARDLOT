"""The pictures on the add-inventory forms: POST /api/inventory/card-scans reads a card's pictures and saves nothing."""

from __future__ import annotations

from fastapi import APIRouter, Request, UploadFile

from ..card_reader import CardPicture, CardReading
from ..deps import CurrentUser
from ..permissions import Permission, require
from ..services.card_photos import MAX_PHOTO_BYTES, web_picture

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


@router.post("/card-scans")
def read_card_scan(
    request: Request, user: CurrentUser, front: UploadFile, back: UploadFile | None = None
) -> CardReading | None:
    """The card's details as far as the pictures show them, for the form to fill in. Null while no card reader is
    connected (see card_reader.py): the form then keeps the pictures and a person fills in the boxes."""
    require(user, "scan cards", Permission.EDIT_CARDS)
    reader = request.app.state.card_reader
    if reader is None:
        return None
    return reader.read(_picture(front), _picture(back) if back else None)


def _picture(upload: UploadFile) -> CardPicture:
    picture = web_picture(upload.file.read(MAX_PHOTO_BYTES + 1))
    return CardPicture(picture.data, picture.content_type)
