"""GET and PUT /api/business: who this CARDLOT belongs to (#428), for Settings › My business, reports and invoices."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..services import business

router = APIRouter(prefix="/api/business", tags=["business"])


class BusinessIn(BaseModel):
    legal_name: str = Field(max_length=120)
    display_name: str = Field(default="", max_length=120)
    address: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=120)


class BusinessOut(BusinessIn):
    model_config = ConfigDict(from_attributes=True)


@router.get("")
def get_business(session: DbSession, _user: CurrentUser) -> BusinessOut:
    return BusinessOut.model_validate(business.profile(session))


@router.put("")
def save_business(body: BusinessIn, session: DbSession, user: CurrentUser) -> BusinessOut:
    row = business.save(session, user, body.model_dump())
    session.commit()
    return BusinessOut.model_validate(row)
