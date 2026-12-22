"""The Connections tab in Settings (#211): for each outside service, whether it is connected, from what the server
knows. Keys stay on the PC: nothing here shows a key, not even part of one, or takes one."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import func, select

from ..deps import CurrentUser, DbSession
from ..models import BankConnection
from ..services import ebay_account

router = APIRouter(prefix="/api/connections", tags=["connections"])


class ConnectionOut(BaseModel):
    key: str  # "bank", "ebay", "whatnot" or "youtube"
    # The keys for it are on the PC, so a person can connect it now (or, for a key alone, it already is).
    keys_on_pc: bool
    connected: bool


@router.get("")
def list_connections(request: Request, session: DbSession, _user: CurrentUser) -> list[ConnectionOut]:
    state = request.app.state
    ebay = state.ebay
    outside = state.outside_analytics
    banks = session.scalar(select(func.count()).select_from(BankConnection)) or 0
    ebay_connected = ebay is not None and ebay_account.connection(session, ebay) is not None
    whatnot = getattr(outside, "_whatnot", None) is not None
    youtube = getattr(outside, "_youtube", None) is not None
    return [
        ConnectionOut(key="bank", keys_on_pc=state.plaid is not None, connected=state.plaid is not None and banks > 0),
        ConnectionOut(key="ebay", keys_on_pc=ebay is not None, connected=ebay_connected),
        ConnectionOut(key="whatnot", keys_on_pc=whatnot, connected=whatnot),
        ConnectionOut(key="youtube", keys_on_pc=youtube, connected=youtube),
    ]
