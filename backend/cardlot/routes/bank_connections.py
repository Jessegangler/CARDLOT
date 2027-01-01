"""Live bank connections (B7 A): /api/bookkeeping/bank-connections. See services/bank_connections.py."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError, NotFound
from ..models import BankConnection
from ..permissions import Permission, require
from ..plaid import PlaidClient
from ..services import bank_connections

router = APIRouter(prefix="/api/bookkeeping/bank-connections", tags=["bank connections"])


class ConnectionOut(BaseModel):
    id: int
    account_id: int
    institution_name: str
    bank_account_mask: str
    environment: str
    start_date: date
    last_synced_at: datetime | None
    needs_account_choice: bool
    needs_sign_in: bool
    error: str

    @classmethod
    def of(cls, connection: BankConnection) -> ConnectionOut:
        return cls(
            id=connection.id,
            account_id=connection.account_id,
            institution_name=connection.institution_name,
            bank_account_mask=connection.bank_account_mask,
            environment=connection.environment,
            start_date=connection.start_date,
            last_synced_at=connection.last_synced_at,
            needs_account_choice=not connection.plaid_account_id and not connection.error_code,
            needs_sign_in=connection.error_code in bank_connections.SIGN_IN_AGAIN_CODES,
            error=connection.error_message,
        )


class ConnectionsOut(BaseModel):
    """``environment`` is empty until the Plaid keys are set on the server."""

    environment: str
    connections: list[ConnectionOut]


class LinkIn(BaseModel):
    account_id: int
    start_date: date | None = None


class LinkOut(BaseModel):
    link_token: str
    url: str


class FinishIn(LinkIn):
    link_token: str


class FinishOut(BaseModel):
    """``connection`` is null while Jesse is still on the bank's page: ask again."""

    connection: ConnectionOut | None


class SharedAccountOut(BaseModel):
    plaid_account_id: str
    name: str
    mask: str


class ChooseAccountIn(BaseModel):
    plaid_account_id: str


@router.get("")
def list_connections(request: Request, session: DbSession, _user: CurrentUser) -> ConnectionsOut:
    plaid = request.app.state.plaid
    connections = session.scalars(select(BankConnection).order_by(BankConnection.id))
    return ConnectionsOut(
        environment=plaid.environment if plaid else "", connections=[ConnectionOut.of(c) for c in connections]
    )


@router.post("/link")
def start_link(body: LinkIn, request: Request, session: DbSession, user: CurrentUser) -> LinkOut:
    """The bank sign-in page to open: to connect an account, or to sign in again. Jesse only."""
    page = bank_connections.start_link(session, _plaid(request), user, body.account_id, body.start_date)
    return LinkOut(link_token=page.link_token, url=page.url)


@router.post("/finish")
def finish_link(body: FinishIn, request: Request, session: DbSession, user: CurrentUser) -> FinishOut:
    """Asked every few seconds while the bank's page is open; saves the connection when Jesse is done there."""
    connection = bank_connections.finish_link(
        session, _plaid(request), user, body.account_id, body.link_token, body.start_date
    )
    session.commit()
    return FinishOut(connection=ConnectionOut.of(connection) if connection else None)


@router.get("/{connection_id}/bank-accounts")
def shared_accounts(
    connection_id: int, request: Request, session: DbSession, _user: CurrentUser
) -> list[SharedAccountOut]:
    """The accounts to choose from when ``needs_account_choice``."""
    shared = bank_connections.bank_accounts_shared(_plaid(request), _load(session, connection_id))
    return [
        SharedAccountOut(plaid_account_id=bank["account_id"], name=bank["name"], mask=bank.get("mask") or "")
        for bank in shared
    ]


@router.post("/{connection_id}/bank-account")
def choose_account(
    connection_id: int, body: ChooseAccountIn, request: Request, session: DbSession, user: CurrentUser
) -> ConnectionOut:
    connection = _load(session, connection_id)
    bank_connections.choose_bank_account(session, _plaid(request), user, connection, body.plaid_account_id)
    session.commit()
    return ConnectionOut.of(connection)


@router.post("/{connection_id}/sync")
def check_now(connection_id: int, request: Request, session: DbSession, user: CurrentUser) -> ConnectionOut:
    require(user, "check the bank", Permission.KEEP_BOOKS)
    connection = _load(session, connection_id)
    bank_connections.sync(session, _plaid(request), connection)
    session.commit()
    return ConnectionOut.of(connection)


@router.delete("/{connection_id}")
def disconnect(connection_id: int, request: Request, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    bank_connections.disconnect(session, _plaid(request), user, _load(session, connection_id))
    session.commit()
    return {"disconnected": True}


def _plaid(request: Request) -> PlaidClient:
    plaid = request.app.state.plaid
    if plaid is None:
        raise BookkeepingError(
            "Live bank feeds are not set up yet: whoever runs this CARDLOT has to get them ready first."
        )
    return plaid


def _load(session: DbSession, connection_id: int) -> BankConnection:
    connection = session.get(BankConnection, connection_id)
    if connection is None:
        raise NotFound("This bank connection is gone already. Nothing was changed. Load this page again.")
    return connection
