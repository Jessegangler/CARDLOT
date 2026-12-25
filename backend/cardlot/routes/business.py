"""GET and PUT /api/business: who this CARDLOT belongs to (#428), for Settings › My business, reports and invoices."""

from __future__ import annotations

from fastapi import APIRouter, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..models import BusinessProfile
from ..services import business, business_choices, business_logo

router = APIRouter(prefix="/api/business", tags=["business"])


class BusinessIn(BaseModel):
    legal_name: str = Field(max_length=120)
    display_name: str = Field(default="", max_length=120)
    address: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=120)
    state: str = Field(default="", max_length=2)
    time_zone: str = Field(default="", max_length=20)
    serial_prefix: str = Field(default="", max_length=5)
    first_month: int = Field(default=0, ge=0, le=12)  # of the business year; 0 keeps the one saved
    bank_account_id: int = Field(default=0, ge=0)  # where the business banks; 0 keeps the one saved


class BankChoice(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class BusinessOut(BusinessIn):
    model_config = ConfigDict(from_attributes=True)

    logo_name: str = ""  # changes with every new logo; "" for none
    first_month_fixed_because: str = ""  # why it can't change any more; "" while it can
    bank_choices: list[BankChoice] = []
    bank_fixed_because: str = ""


class HomeLink(BaseModel):
    title: str = Field(max_length=30)
    url: str = Field(max_length=300)
    note: str = Field(default="", max_length=40)


def _out(session: DbSession, row: BusinessProfile) -> BusinessOut:
    out = BusinessOut.model_validate(row)
    out.first_month_fixed_because = business.first_month_fixed_because(session)
    out.bank_account_id = business.bank_account_id(session)
    out.bank_choices = [BankChoice.model_validate(row) for row in business.bank_choices(session)]
    out.bank_fixed_because = business.bank_fixed_because(session)
    return out


@router.get("")
def get_business(session: DbSession, _user: CurrentUser) -> BusinessOut:
    return _out(session, business.profile(session))


@router.put("")
def save_business(body: BusinessIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business.save(session, user, body.model_dump())
    session.commit()
    return _out(session, row)


@router.get("/logo")
def get_logo(request: Request, session: DbSession, _user: CurrentUser) -> FileResponse:
    return FileResponse(business_logo.logo_path(session, request.app.state.files_dir), media_type="image/png")


@router.put("/logo")
async def save_logo(file: UploadFile, request: Request, session: DbSession, user: CurrentUser) -> BusinessOut:
    data = await file.read(business_logo.MAX_LOGO_BYTES + 1)
    row = business_logo.save_logo(session, user, data, request.app.state.files_dir)
    session.commit()
    return _out(session, row)


@router.delete("/logo")
def remove_logo(session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business_logo.remove_logo(session, user)
    session.commit()
    return _out(session, row)


@router.get("/home-links")
def get_home_links(session: DbSession, _user: CurrentUser) -> list[HomeLink]:
    return [HomeLink(**link) for link in business_choices.home_links(session)]


@router.put("/home-links")
def save_home_links(body: list[HomeLink], session: DbSession, user: CurrentUser) -> list[HomeLink]:
    links = business_choices.save_home_links(session, user, [link.model_dump() for link in body])
    session.commit()
    return [HomeLink(**link) for link in links]
