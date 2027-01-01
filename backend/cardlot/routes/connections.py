"""The Connections page in Settings (#211, #440): how each outside service is doing, and the keys a person enters there.
A key goes in, and never comes out again: no answer here holds one, not even part of one."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession, from_this_pc
from ..errors import BookkeepingError, NotFound
from ..models import User
from ..permissions import Permission, require
from ..services import connections
from ..services.outside_analytics import Source

router = APIRouter(prefix="/api/connections", tags=["connections"])


class ConnectionOut(BaseModel):
    """``key`` is "bank", "ebay", "whatnot" or "youtube"; ``state`` and ``problem`` are explained in
    services/connections.py. ``from_settings``: its key comes from the computer's own settings, so it can't be removed
    here. ``account``: what it is connected to, such as the channel. ``unfinished``: a key is saved, but someone stopped
    before the channel."""

    key: str
    state: connections.State
    problem: str = ""
    checked_at: datetime | None = None
    from_settings: bool = False
    account: str = ""
    unfinished: bool = False


def _out(key: str, found: connections.Connection, from_settings: bool = False, account: str = "") -> ConnectionOut:
    return ConnectionOut(
        key=key,
        state=found.state,
        problem=found.problem,
        checked_at=found.checked_at,
        from_settings=from_settings,
        account=account,
    )


def _youtube(request: Request) -> ConnectionOut:
    youtube = request.app.state.youtube_connection
    found = connections.figures(request.app.state.outside_analytics, Source.YOUTUBE)
    account = "" if found.state == connections.State.NOT_CONNECTED else youtube.saved().get("channel", "")
    row = _out(Source.YOUTUBE, found, youtube.is_from_settings(), account)
    row.unfinished = bool(youtube.saved().get("key")) and not youtube.saved().get("channel")
    return row


def _whatnot(request: Request) -> ConnectionOut:
    found = connections.figures(request.app.state.outside_analytics, Source.WHATNOT)
    return _out(Source.WHATNOT, found, request.app.state.whatnot_connection.is_from_settings())


@router.get("")
def list_connections(request: Request, session: DbSession, _user: CurrentUser) -> list[ConnectionOut]:
    """Asks none of the services anything, so the page opens at once. The practice copy connects to nothing, also when
    its books were copied from ones that do."""
    if request.app.state.practice_copy:
        return [_out(key, connections.NOT_CONNECTED) for key in ("bank", "ebay", "whatnot", "youtube")]
    return [
        _out("bank", connections.bank(session, request.app.state.plaid)),
        _out("ebay", connections.ebay(session, request.app.state.ebay)),
        _whatnot(request),
        _youtube(request),
    ]


@router.post("/{service}/check")
def check_connection(
    service: Literal["whatnot", "youtube"], request: Request, session: DbSession, _user: CurrentUser
) -> ConnectionOut:
    """Reaches the service now, unless it answered well a short while ago. The bank and eBay are checked all day by
    themselves."""
    analytics = request.app.state.outside_analytics
    analytics.forget_failure(Source(service))
    connections.keep_notice(session, Source(service), analytics.figures(session, Source(service)))
    return _youtube(request) if service == Source.YOUTUBE else _whatnot(request)


def _may_connect(request: Request, user: User) -> None:
    require(user, "connect a service", Permission.CONNECT)
    if request.app.state.practice_copy:
        raise BookkeepingError("This is a practice copy. It doesn't connect to real accounts.")


def _only_in_private(request: Request) -> None:
    if not (from_this_pc(request) or request.url.scheme == "https"):
        raise BookkeepingError(
            "This connection isn't private, so the key wasn't used. Open CARDLOT on the computer it runs on, or at "
            "an address that starts with https."
        )


class KeyIn(BaseModel):
    key: str


@router.post("/whatnot/key")
def save_whatnot_key(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Tried at Whatnot first, and connected at once. Asks for the password again, as for YouTube."""
    _may_connect(request, user)
    _only_in_private(request)
    request.app.state.whatnot_connection.save_key(session, user, body.key)
    session.commit()
    connections.keep_notice(session, Source.WHATNOT, request.app.state.outside_analytics.last_look(Source.WHATNOT))
    return _whatnot(request)


@router.delete("/whatnot")
def disconnect_whatnot(request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Removes the saved key. The key itself can only be deleted at Whatnot, so the page says how."""
    _may_connect(request, user)
    request.app.state.whatnot_connection.disconnect(session, user)
    session.commit()
    connections.keep_notice(session, Source.WHATNOT, None)
    return _whatnot(request)


@router.post("/youtube/key")
def save_youtube_key(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Tried at YouTube first. Not connected yet: the channel's name comes next. While sign-in is on, the password is
    asked for again before this (deps.ASKS_PASSWORD_AGAIN)."""
    _may_connect(request, user)
    _only_in_private(request)
    request.app.state.youtube_connection.save_key(session, user, body.key)
    session.commit()
    return _youtube(request)


class ChannelIn(BaseModel):
    channel: str


@router.post("/youtube/channel")
def save_youtube_channel(body: ChannelIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    _may_connect(request, user)
    request.app.state.youtube_connection.save_channel(session, user, body.channel)
    session.commit()
    connections.keep_notice(session, Source.YOUTUBE, request.app.state.outside_analytics.last_look(Source.YOUTUBE))
    return _youtube(request)


@router.delete("/youtube")
def disconnect_youtube(request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Removes the saved key. The key itself can only be deleted at Google, so the page says how."""
    _may_connect(request, user)
    request.app.state.youtube_connection.disconnect(session, user)
    session.commit()
    connections.keep_notice(session, Source.YOUTUBE, None)
    return _youtube(request)


class EbayNoticesOut(BaseModel):
    """What eBay's developer site asks for under "Marketplace account deletion" (#462)."""

    address: str
    verification_token: str


@router.get("/ebay-notices")
def ebay_notices(request: Request, user: CurrentUser) -> EbayNoticesOut:
    """To copy and paste at eBay, once. The token only proves to eBay that the address is ours: it opens nothing."""
    require(user, "see what to paste at eBay", Permission.CONNECT)
    receiver = request.app.state.notice_receiver
    if receiver is None:
        raise NotFound("EBAY_NOTICES_URL and EBAY_NOTICES_PASSWORD are not set on the server yet.")
    return EbayNoticesOut(address=receiver.address_for_ebay, verification_token=receiver.verification_token)
