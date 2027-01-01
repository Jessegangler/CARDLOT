"""CARDLOT's own Plaid keys, typed on the Connections page (#440) by whoever runs this CARDLOT. Signing in to a bank
with them is bank_connections.py. Never for a business that isn't ours: Plaid's rules most likely forbid it (#519).

New ones wait under ``new_`` until both are there. They win over PLAID_CLIENT_ID and the others from the computer's own
settings, which keep working. Typed ones are always for real banks: the pretend ones are for developers.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import BankConnection, User
from ..own_keys import OwnKeys
from ..plaid import PlaidClient, PlaidError
from . import business
from .typed_keys import TypedKeys

CLIENT_ID, SECRET = "client_id", "secret"
NEW_CLIENT_ID = "new_client_id"
REAL_BANKS = "production"
CLIENT_ID_SHAPE = re.compile(r"[0-9a-f]{24}")
SECRET_SHAPE = re.compile(r"[0-9a-f]{30}")
# Only used to see that the two were swapped. Plaid doesn't promise these shapes, so another one is tried all the same.
KEY_CHARACTERS = re.compile(r"[A-Za-z0-9_\-]+")
# What to do for Plaid's own names for a problem: https://plaid.com/docs/errors/invalid-input/
PROBLEMS = {
    "INVALID_API_KEYS": "Plaid doesn't know these two together. Copy the “Production” secret, not the “Sandbox” one. "
    "If that was it, go one step back and copy the “client_id” again.",
    "UNAUTHORIZED_ENVIRONMENT": "Plaid hasn't given you real banks yet. Wait for its email, then paste the secret "
    "again.",
}


class PlaidKeys(TypedKeys):
    service = "plaid"
    name = "Plaid's keys"

    def __init__(
        self,
        own_keys: OwnKeys | None,
        from_settings: PlaidClient | None,
        make_client: Callable[[str, str, str], PlaidClient] = PlaidClient,
    ) -> None:
        super().__init__(own_keys)
        self._from_settings = from_settings
        self.make_client = make_client
        self.client: PlaidClient | None = from_settings
        self.changed: Callable[[PlaidClient | None], None] = lambda _client: None
        self._start()

    def are_from_settings(self) -> bool:
        return self.client is not None and self.client is self._from_settings

    def save_client_id(self, session: Session, typed: str) -> None:
        """Only its shape can be told without the secret."""
        own_keys = self._ready_to_save()
        client_id = typed.strip()
        if not client_id:
            raise BookkeepingError("Paste the “client_id” first.")
        if SECRET_SHAPE.fullmatch(client_id):
            raise BookkeepingError("This looks like the secret. You need the “client_id”, above it.")
        if not KEY_CHARACTERS.fullmatch(client_id):
            raise BookkeepingError("There is more here than the “client_id”. Use the copy button beside it at Plaid.")
        with self._lock:
            self._refuse_another_account(session, client_id)
            own_keys.save(self.service, **{NEW_CLIENT_ID: client_id})
            self._saved = own_keys.of(self.service)

    def save_secret(self, session: Session, user: User, typed: str) -> None:
        """Tried at Plaid by asking for a page to sign in to a bank, which connects nothing and costs nothing."""
        own_keys = self._ready_to_save()
        secret = typed.strip()
        if not secret:
            raise BookkeepingError("Paste the secret first.")
        if CLIENT_ID_SHAPE.fullmatch(secret):
            raise BookkeepingError("This looks like the “client_id”. You need the “Production” secret, below it.")
        if not KEY_CHARACTERS.fullmatch(secret):
            raise BookkeepingError("There is more here than the secret. Use the copy button beside it at Plaid.")
        with self._lock:
            client_id = self.saved().get(NEW_CLIENT_ID) or self.saved().get(CLIENT_ID)
            if not client_id:
                raise BookkeepingError("The “client_id” isn't saved yet. Go one step back and paste it first.")
            self._refuse_another_account(session, client_id)
            try:
                self.make_client(client_id, secret, REAL_BANKS).create_link_page(user.id, None, business.today(session))
            except PlaidError as error:
                raise BookkeepingError(PROBLEMS.get(error.code, str(error))) from error
            own_keys.replace(self.service, {CLIENT_ID: client_id, SECRET: secret})
            self._use_saved()
            audit.log(session, user, "connection.key", "connection", self.service, self.name)

    def remove(self, session: Session, user: User) -> None:
        if session.scalars(select(BankConnection.id)).first() is not None:
            raise BookkeepingError(
                "A bank is still connected with these keys, and Plaid counts it until it is disconnected. Disconnect "
                "it first, under Bookkeeping › Accounting › Bank accounts."
            )
        self.disconnect(session, user)

    def _refuse_another_account(self, session: Session, client_id: str) -> None:
        """A connected bank belongs to the Plaid account it was made with, and only that one can end it."""
        now = self.client
        if now is None or (now.client_id, now.environment) == (client_id, REAL_BANKS):
            return
        connected = select(BankConnection.id).where(BankConnection.environment == now.environment)
        if session.scalars(connected).first() is not None:
            raise BookkeepingError(
                "A bank is connected with other Plaid keys than these. Disconnect it first, under Bookkeeping › "
                "Accounting › Bank accounts. Then paste the new keys and connect it again."
            )

    def _use(self, saved: dict[str, str]) -> None:
        client_id, secret = saved.get(CLIENT_ID), saved.get(SECRET)
        self.client = self.make_client(client_id, secret, REAL_BANKS) if client_id and secret else self._from_settings
        self.changed(self.client)
