"""Settings › Notifications: which urgent news a person gets by email, and the code that proves the mailbox is theirs.
See services/alert_emails.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import UTC, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..models import User
from ..services import alert_emails, daily_summary

router = APIRouter(prefix="/api/users/me/alert-emails", tags=["users"])


class TimesIn(BaseModel):
    """Hours from 0 to 23 on the business's clock. The same twice: no quiet hours."""

    quiet_from: int
    quiet_to: int
    summary: bool
    summary_at: int


class AlertEmailsOut(BaseModel):
    """``can_send``: false until whoever runs CARDLOT has set up email. ``kinds`` has only what can come by email."""

    can_send: bool
    address: str
    confirmed: bool
    kinds: dict[str, bool]
    times: TimesIn


class ChoicesIn(BaseModel):
    kinds: dict[str, bool]


class CodeIn(BaseModel):
    code: str


@router.get("")
def my_alert_emails(request: Request, session: DbSession, user: CurrentUser) -> AlertEmailsOut:
    return _out(request, session, user)


@router.put("")
def choose(body: ChoicesIn, request: Request, session: DbSession, user: CurrentUser) -> AlertEmailsOut:
    alert_emails.choose(session, user, body.kinds, datetime.now(UTC))
    session.commit()
    return _out(request, session, user)


@router.put("/times")
def save_times(body: TimesIn, request: Request, session: DbSession, user: CurrentUser) -> AlertEmailsOut:
    daily_summary.save_times(session, user, daily_summary.Times(**body.model_dump()), datetime.now(UTC))
    session.commit()
    return _out(request, session, user)


@router.post("/code")
def send_code(request: Request, session: DbSession, user: CurrentUser) -> dict[str, str]:
    if not _can_send(request):
        raise BookkeepingError("CARDLOT can't send email yet.")
    code = alert_emails.new_code(session, user, datetime.now(UTC))
    to = user.email
    session.commit()
    text = alert_emails.CODE_MAIL.format(code=code)
    if not request.app.state.mailer.send_or_log(to, alert_emails.CODE_SUBJECT, text):
        raise BookkeepingError("The email couldn't be sent. Try again later.")
    return {"sent_to": to}


@router.post("/confirm")
def confirm(body: CodeIn, request: Request, session: DbSession, user: CurrentUser) -> AlertEmailsOut:
    is_right = alert_emails.confirm(session, user, body.code, datetime.now(UTC))
    session.commit()
    if not is_right:
        raise BookkeepingError("That is not the code. Look at the newest email, and type its six digits.")
    return _out(request, session, user)


def _can_send(request: Request) -> bool:
    return request.app.state.mailer is not None and not request.app.state.practice_copy


def _out(request: Request, session: Session, user: User) -> AlertEmailsOut:
    return AlertEmailsOut(
        can_send=_can_send(request),
        address=user.email or "",
        confirmed=bool(alert_emails.confirmed_address(session, user)),
        kinds=alert_emails.choices(session, user),
        times=TimesIn(**asdict(daily_summary.times(session, user))),
    )
