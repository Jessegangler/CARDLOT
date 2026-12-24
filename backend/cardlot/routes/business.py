"""GET and PUT /api/business: who this CARDLOT belongs to (#428), for Settings › My business, reports and invoices."""

from __future__ import annotations

from fastapi import APIRouter, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..services import business, business_logo

router = APIRouter(prefix="/api/business", tags=["business"])


class BusinessIn(BaseModel):
    legal_name: str = Field(max_length=120)
    display_name: str = Field(default="", max_length=120)
    address: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=120)
    time_zone: str = Field(default="", max_length=20)
    serial_prefix: str = Field(default="", max_length=5)


class BusinessOut(BusinessIn):
    model_config = ConfigDict(from_attributes=True)

    logo_name: str = ""  # changes with every new logo; "" for none


@router.get("")
def get_business(session: DbSession, _user: CurrentUser) -> BusinessOut:
    return BusinessOut.model_validate(business.profile(session))


@router.put("")
def save_business(body: BusinessIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business.save(session, user, body.model_dump())
    session.commit()
    return BusinessOut.model_validate(row)


@router.get("/logo")
def get_logo(request: Request, session: DbSession, _user: CurrentUser) -> FileResponse:
    return FileResponse(business_logo.logo_path(session, request.app.state.files_dir), media_type="image/png")


@router.put("/logo")
async def save_logo(file: UploadFile, request: Request, session: DbSession, user: CurrentUser) -> BusinessOut:
    data = await file.read(business_logo.MAX_LOGO_BYTES + 1)
    row = business_logo.save_logo(session, user, data, request.app.state.files_dir)
    session.commit()
    return BusinessOut.model_validate(row)


@router.delete("/logo")
def remove_logo(session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business_logo.remove_logo(session, user)
    session.commit()
    return BusinessOut.model_validate(row)
