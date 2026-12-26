"""What the front desk of a server asks of a business (#443). Only there on a server with a front desk, which lets no
request from outside through to these: they aren't under /api, and only the desk itself sends the header."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from ..db import start_transaction
from ..deps import DbSession
from ..errors import PermissionDenied
from ..front_desk.server import FROM_DESK
from ..services import new_business


def from_the_desk(request: Request) -> None:
    if FROM_DESK not in request.headers:
        raise PermissionDenied("Only the front desk asks this.")


router = APIRouter(dependencies=[Depends(from_the_desk)], include_in_schema=False)


class FirstOwnerIn(BaseModel):
    business_name: str
    username: str
    display_name: str = ""


class LinkOut(BaseModel):
    link: str


@router.post("/first-owner")
def first_owner(body: FirstOwnerIn, request: Request, session: DbSession) -> LinkOut:
    start_transaction(session)
    address = request.app.state.address
    link = new_business.first_owner(session, body.business_name, body.username, body.display_name, address)
    session.commit()
    return LinkOut(link=link)
