"""/api/first-start: the first four pages of a new business, and its "Getting set up" list (#441)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..services import first_start

router = APIRouter(prefix="/api/first-start", tags=["first start"])


class StepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    is_done: bool
    put: first_start.Put


class FirstStartOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    show: first_start.Show
    page: int
    came_from: str
    used: list[str]
    steps: list[StepOut]


class PageIn(BaseModel):
    page: int


class UsesIn(BaseModel):
    used: list[Annotated[str, Field(max_length=20)]] = Field(max_length=20)
    sells_sports: bool
    other_cards: list[Annotated[str, Field(max_length=80)]] = Field(default=[], max_length=40)


class CameFromIn(BaseModel):
    came_from: str = Field(max_length=20)


class StepIn(BaseModel):
    put: first_start.Put


@router.get("")
def get_first_start(session: DbSession, _user: CurrentUser) -> FirstStartOut:
    return FirstStartOut.model_validate(first_start.state(session))


@router.put("/page")
def go_to_page(body: PageIn, session: DbSession, user: CurrentUser) -> FirstStartOut:
    first_start.go_to(session, user, body.page)
    session.commit()
    return get_first_start(session, user)


@router.put("/what-we-do")
def save_what_we_do(body: UsesIn, session: DbSession, user: CurrentUser) -> FirstStartOut:
    first_start.save_uses(session, user, body.used, body.sells_sports, body.other_cards)
    session.commit()
    return get_first_start(session, user)


@router.put("/came-from")
def save_came_from(body: CameFromIn, session: DbSession, user: CurrentUser) -> FirstStartOut:
    first_start.save_came_from(session, user, body.came_from)
    session.commit()
    return get_first_start(session, user)


@router.put("/steps/{key}")
def put_step(key: str, body: StepIn, session: DbSession, user: CurrentUser) -> FirstStartOut:
    first_start.put_step(session, user, key, body.put)
    session.commit()
    return get_first_start(session, user)


@router.post("/look-around")
def look_around(request: Request, session: DbSession, _user: CurrentUser) -> dict[str, bool]:
    """Makes the made-up business, or finds it ready. From then on the browser asks that one (look_around.py)."""
    first_start.state(session)  # refused in a CARDLOT that was there already
    made_up = request.app.state.look_around
    if made_up is None:
        raise BookkeepingError("This is a practice copy already, so there is nothing to look around in.")
    made_up.open()
    return {"ready": True}


@router.post("/close")
def close(session: DbSession, user: CurrentUser) -> FirstStartOut:
    first_start.close(session, user)
    session.commit()
    return get_first_start(session, user)
