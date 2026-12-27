"""Help › "Ask us" and "Something's missing" (#452)."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from .. import __version__
from ..deps import CurrentUser
from ..errors import BookkeepingError
from ..help_desk import AskedKind, HelpDesk
from ..services.password_links import clean_email

router = APIRouter(prefix="/api/help", tags=["help"])

LONGEST_TEXT = 4000
# "inventory/db": the page, never which card or show is open on it.
PAGE = r"^[a-z-]{1,30}(/[a-z-]{1,30})?$"
# "POST /api/sales/… answered 400": only the first word of the address. What follows can name a card, a person or a
# file, and nobody can tell a name in small letters from a word of ours.
FAILED_REQUEST = r"^$|^[A-Z]{3,6} /api/[a-z-]{1,40}(/…)? answered \d{1,3}$"


class HelpDeskOut(BaseModel):
    """``answer_time`` is a promise, so it is only there when whoever answers has set it."""

    can_ask: bool
    answer_time: str
    version: str


class AskIn(BaseModel):
    kind: AskedKind
    text: str = Field(max_length=LONGEST_TEXT)
    answer_to: str = ""
    page: str = Field(pattern=PAGE)
    last_error: str = Field(default="", pattern=FAILED_REQUEST)


class AskedOut(BaseModel):
    sent: bool


@router.get("")
def help_desk(request: Request, _user: CurrentUser) -> HelpDeskOut:
    desk: HelpDesk | None = request.app.state.help_desk
    return HelpDeskOut(can_ask=desk is not None, answer_time=desk.answer_time if desk else "", version=__version__)


@router.post("/ask")
def ask(request: Request, user: CurrentUser, asked: AskIn) -> AskedOut:
    desk: HelpDesk | None = request.app.state.help_desk
    if desk is None:
        raise BookkeepingError("This CARDLOT can't send questions yet. Ask whoever runs it.")
    text = asked.text.strip()
    if not text:
        raise BookkeepingError("Write what you want to ask first.")
    if asked.kind is AskedKind.QUESTION and not asked.answer_to.strip():
        raise BookkeepingError("Fill in your email address, or nobody can answer you.")
    answer_to = clean_email(asked.answer_to) if asked.answer_to.strip() else ""
    if not desk.send(user.id, asked.kind, text, answer_to, asked.page, __version__, asked.last_error):
        raise BookkeepingError("It could not be sent, and nothing else changed. Try again in a few minutes.")
    return AskedOut(sent=True)
