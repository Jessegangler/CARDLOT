"""The Connections page in Settings (#211, #440): how each outside service is doing, and the keys a person enters there.
A key goes in, and never comes out again: no answer here holds one, not even part of one."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import CurrentUser, DbSession, from_this_pc
from ..errors import BookkeepingError, NotFound
from ..models import User
from ..permissions import Permission, require
from ..services import connections, ebay_account, ebay_health
from ..services.ebay_keys import EbayKeys
from ..services.outside_analytics import Source
from ..services.plaid_keys import PlaidKeys

router = APIRouter(prefix="/api/connections", tags=["connections"])


class ConnectionOut(BaseModel):
    """``key`` is "bank", "ebay", "whatnot" or "youtube"; ``state`` and ``problem`` are explained in
    services/connections.py. What the others say:

    * ``from_settings``: its key comes from the computer's own settings, so it can't be removed here
    * ``account``: what it is connected to, such as the channel
    * ``unfinished``: a key is saved, but not the channel yet. For eBay: signed in, but the policies aren't picked
    * ``can_sign_in``: CARDLOT's own keys at that service are there, so a person only signs in, or for YouTube only
      types the channel's name
    * ``takes_keys``: whoever runs this CARDLOT types those keys here
    * ``brought_in``: how many transactions the bank sent by itself
    """

    key: str
    state: connections.State
    problem: str = ""
    checked_at: datetime | None = None
    from_settings: bool = False
    account: str = ""
    unfinished: bool = False
    can_sign_in: bool = False
    takes_keys: bool = False
    brought_in: int = 0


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
    row.can_sign_in = youtube.needs_only_the_channel()
    row.unfinished = bool(youtube.saved().get("key")) and not youtube.saved().get("channel")
    return row


def _whatnot(request: Request) -> ConnectionOut:
    found = connections.figures(request.app.state.outside_analytics, Source.WHATNOT)
    return _out(Source.WHATNOT, found, request.app.state.whatnot_connection.is_from_settings())


def _from_settings(request: Request, keys: EbayKeys | PlaidKeys) -> bool:
    """A business that shares its server never hears that CARDLOT has keys of its own (#463)."""
    return not request.app.state.business_id and keys.are_from_settings()


def _bank(request: Request, session: Session) -> ConnectionOut:
    keys = request.app.state.plaid_keys
    row = _out("bank", connections.bank(session, request.app.state.plaid), _from_settings(request, keys))
    row.can_sign_in, row.takes_keys = request.app.state.plaid is not None, keys.takes_keys()
    row.brought_in = connections.brought_in_by_the_bank(session)
    return row


def _ebay(request: Request, session: Session) -> ConnectionOut:
    ebay, keys = request.app.state.ebay, request.app.state.ebay_keys
    row = _out("ebay", connections.ebay(session, ebay), _from_settings(request, keys))
    row.can_sign_in, row.takes_keys = ebay is not None, keys.takes_keys()
    signed_in = ebay_account.connection(session, ebay) if ebay else None
    row.unfinished = signed_in is not None and not ebay_account.is_ready(signed_in)
    return row


@router.get("")
def list_connections(request: Request, session: DbSession, _user: CurrentUser) -> list[ConnectionOut]:
    """Asks none of the services anything, so the page opens at once. The practice copy connects to nothing, also when
    its books were copied from ones that do."""
    if request.app.state.practice_copy:
        return [_out(key, connections.NOT_CONNECTED) for key in ("bank", "ebay", "whatnot", "youtube")]
    return [
        _bank(request, session),
        _ebay(request, session),
        _whatnot(request),
        _youtube(request),
    ]


class StateOut(BaseModel):
    """What a note elsewhere needs to know, for anyone signed in: never the problem, which can name the bank."""

    key: str
    state: connections.State
    unfinished: bool


@router.get("/states")
def connection_states(request: Request, session: DbSession, user: CurrentUser) -> list[StateOut]:
    rows = list_connections(request, session, user)
    return [StateOut(key=row.key, state=row.state, unfinished=row.unfinished) for row in rows]


class FilesOut(BaseModel):
    """When the last file came in, and the newest day in it. None: no file yet."""

    key: Literal["bank", "paypal", "venmo", "whatnot"]
    newest: date | None
    brought_in: datetime | None


@router.get("/files")
def newest_files(session: DbSession, _user: CurrentUser) -> list[FilesOut]:
    return [
        FilesOut(key=key, newest=last.newest if last else None, brought_in=last.brought_in if last else None)
        for key, last in connections.newest_in_files(session).items()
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


def _may_type_keys(request: Request, user: User) -> None:
    _may_connect(request, user)
    _only_in_private(request)


class KeyIn(BaseModel):
    key: str


@router.post("/ebay/app-id")
def save_ebay_app_id(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    _may_type_keys(request, user)
    request.app.state.ebay_keys.save_app_id(session, body.key)
    return _ebay(request, session)


@router.post("/ebay/cert-id")
def save_ebay_cert_id(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Tried at eBay together with the App ID."""
    _may_type_keys(request, user)
    request.app.state.ebay_keys.save_cert_id(session, user, body.key)
    session.commit()
    return _ebay(request, session)


@router.post("/ebay/redirect-name")
def save_ebay_redirect_name(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """With this one the keys are used, without a restart. Signing in comes next (/api/sabo/ebay/sign-in)."""
    _may_type_keys(request, user)
    request.app.state.ebay_keys.save_redirect_name(session, user, body.key)
    session.commit()
    return _ebay(request, session)


@router.delete("/ebay")
def disconnect_ebay(request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Forgets the sign-in, and keeps CARDLOT's own keys. Only the seller can end the access at eBay itself, so the page
    says how (https://developer.ebay.com/support/knowledge-base/566)."""
    _may_connect(request, user)
    ebay_account.forget_sign_in(session, user)
    ebay_health.disconnected(session)
    session.commit()
    request.app.state.outside_analytics.forget_ebay()
    return _ebay(request, session)


@router.delete("/ebay/keys")
def remove_ebay_keys(request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    _may_connect(request, user)
    request.app.state.ebay_keys.remove(session, user)
    session.commit()
    return _ebay(request, session)


@router.post("/bank/client-id")
def save_plaid_client_id(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    _may_type_keys(request, user)
    request.app.state.plaid_keys.save_client_id(session, body.key)
    return _bank(request, session)


@router.post("/bank/secret")
def save_plaid_secret(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Tried at Plaid, and used without a restart. Signing in to the bank comes next (bank_connections.py)."""
    _may_type_keys(request, user)
    request.app.state.plaid_keys.save_secret(session, user, body.key)
    session.commit()
    return _bank(request, session)


@router.delete("/bank/keys")
def remove_plaid_keys(request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    _may_connect(request, user)
    request.app.state.plaid_keys.remove(session, user)
    session.commit()
    return _bank(request, session)


@router.post("/whatnot/key")
def save_whatnot_key(body: KeyIn, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    """Tried at Whatnot first, and connected at once. Asks for the password again, as for YouTube."""
    _may_type_keys(request, user)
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
    _may_type_keys(request, user)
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
    return _what_to_paste(request)


class NoticesIn(BaseModel):
    address: str
    password: str


@router.post("/ebay-notices")
def save_ebay_notices(body: NoticesIn, request: Request, session: DbSession, user: CurrentUser) -> EbayNoticesOut:
    """Where eBay's notices wait for CARDLOT. Tried first."""
    _may_type_keys(request, user)
    request.app.state.ebay_notices.save(session, user, body.address, body.password)
    session.commit()
    return _what_to_paste(request)


def _what_to_paste(request: Request) -> EbayNoticesOut:
    receiver = request.app.state.notice_receiver
    if receiver is None:
        raise NotFound("CARDLOT doesn't know yet where eBay's notices wait.")
    return EbayNoticesOut(address=receiver.address_for_ebay, verification_token=receiver.verification_token)
