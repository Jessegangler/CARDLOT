"""CARDLOT's own eBay keys, typed on the Connections page (#440) by whoever runs this CARDLOT. Signing in with them is
ebay_account.py.

eBay gives three: the App ID, the Cert ID and the redirect name (RuName). They are used together, so new ones wait
under ``new_`` until all three are there, and what worked keeps working until then. They win over EBAY_CLIENT_ID and the
others from the computer's own settings, which keep working too.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..ebay import EbayClient
from ..ebay_notices import SHORTEST_PASSWORD, NoticeReceiver
from ..errors import BookkeepingError
from ..models import EbayConnection, User
from ..own_keys import OwnKeys
from .typed_keys import TypedKeys

APP_ID, CERT_ID, REDIRECT_NAME = "app_id", "cert_id", "redirect_name"
NEW = "new_"
ALL_THREE = (APP_ID, CERT_ID, REDIRECT_NAME)
# An App ID is Title-App-PRD-… with letters and digits, a Cert ID PRD-…, and a Dev ID only digits, a to f and dashes.
# SBX instead of PRD is eBay's pretend site, for developers.
APP_ID_SHAPE = re.compile(r"[A-Za-z0-9_\-]+-(PRD|SBX)-[A-Za-z0-9\-]+")
CERT_ID_SHAPE = re.compile(r"(PRD|SBX)-[A-Za-z0-9\-]+")
DEV_ID_SHAPE = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
REDIRECT_NAME_SHAPE = re.compile(r"[A-Za-z0-9_.]+(-[A-Za-z0-9_.]+){2,}")
ENVIRONMENTS = {"PRD": "production", "SBX": "sandbox"}


class EbayKeys(TypedKeys):
    service = "ebay"
    name = "eBay's keys"

    def __init__(
        self,
        own_keys: OwnKeys | None,
        from_settings: EbayClient | None,
        make_client: Callable[[str, str, str, str], EbayClient] = EbayClient,
    ) -> None:
        super().__init__(own_keys)
        self._from_settings = from_settings
        self.make_client = make_client
        self.client: EbayClient | None = from_settings
        self.changed: Callable[[EbayClient | None], None] = lambda _client: None
        self._start()

    def are_from_settings(self) -> bool:
        return self.client is not None and self.client is self._from_settings

    def save_app_id(self, session: Session, typed: str) -> None:
        """Only its shape can be told without the Cert ID."""
        own_keys = self._ready_to_save()
        app_id = _checked_app_id(typed)
        with self._lock:
            self._refuse_another_app(session, app_id)
            own_keys.replace(self.service, {**self._in_use(), NEW + APP_ID: app_id})
            self._saved = own_keys.of(self.service)

    def save_cert_id(self, session: Session, user: User, typed: str) -> None:
        """Tried at eBay together with the App ID. A new Cert ID for the same App ID counts at once: eBay keeps the
        sign-in (https://developer.ebay.com/api-docs/static/gs_resetting-your-cert-id-new.html)."""
        own_keys = self._ready_to_save()
        with self._lock:
            app_id = self.saved().get(NEW + APP_ID) or self.saved().get(APP_ID)
            if not app_id:
                raise BookkeepingError("The App ID isn't saved yet. Go one step back and paste it first.")
            cert_id = _checked_cert_id(typed, app_id)
            self.make_client(app_id, cert_id, "", _environment(app_id)).check_keys()
            in_use = self._in_use()
            if in_use.get(APP_ID) == app_id:
                own_keys.replace(self.service, {**in_use, CERT_ID: cert_id})
                self._use_saved()
            else:
                own_keys.save(self.service, **{NEW + APP_ID: app_id, NEW + CERT_ID: cert_id})
                self._saved = own_keys.of(self.service)
            audit.log(session, user, "connection.key", "connection", self.service, self.name)

    def save_redirect_name(self, session: Session, user: User, typed: str) -> None:
        """The last of the three. eBay only tells on its sign-in page whether it is right."""
        own_keys = self._ready_to_save()
        redirect_name = _checked_redirect_name(typed)
        with self._lock:
            saved = self.saved()
            ready = {key: saved.get(NEW + key) or saved.get(key) for key in (APP_ID, CERT_ID)}
            if saved.get(NEW + APP_ID) and not saved.get(NEW + CERT_ID) or not all(ready.values()):
                raise BookkeepingError("The Cert ID isn't saved yet. Go one step back and paste it first.")
            self._refuse_another_app(session, ready[APP_ID])
            own_keys.replace(self.service, {**ready, REDIRECT_NAME: redirect_name})
            self._use_saved()
            audit.log(session, user, "connection.key", "connection", self.service, self.name)

    def remove(self, session: Session, user: User) -> None:
        if session.scalars(select(EbayConnection.id)).first() is not None:
            raise BookkeepingError("You are still signed in to eBay with these keys. Press Disconnect first.")
        self.disconnect(session, user)

    def _refuse_another_app(self, session: Session, app_id: str) -> None:
        """A sign-in belongs to the App ID it was made with."""
        now = self.client
        if now is None or now.client_id == app_id:
            return
        signed_in = select(EbayConnection.id).where(EbayConnection.environment == now.environment)
        if session.scalars(signed_in).first() is not None:
            raise BookkeepingError(
                "This is another App ID than the one you are signed in to eBay with. Your sign-in only works with that "
                "one. To change it, press Disconnect under eBay first, then sign in again with the new keys."
            )

    def _in_use(self) -> dict[str, str]:
        """All three, or nothing."""
        saved = self.saved()
        return {key: saved[key] for key in ALL_THREE} if all(saved.get(key) for key in ALL_THREE) else {}

    def _use(self, saved: dict[str, str]) -> None:
        keys = self._in_use()
        if keys:
            self.client = self.make_client(*(keys[key] for key in ALL_THREE), _environment(keys[APP_ID]))
        else:
            self.client = self._from_settings
        self.changed(self.client)


class EbayNotices(TypedKeys):
    """Where eBay's notices about closed accounts wait (receiver/README.md): its address and password."""

    service = "ebay_notices"
    name = "eBay's notices"

    def __init__(self, own_keys: OwnKeys | None, from_settings: NoticeReceiver | None) -> None:
        super().__init__(own_keys)
        self._from_settings = from_settings
        self.receiver: NoticeReceiver | None = from_settings
        self.changed: Callable[[NoticeReceiver | None], None] = lambda _receiver: None
        self._start()

    def save(self, session: Session, user: User, address: str, password: str) -> None:
        """Asked for what waits there first, which changes nothing."""
        own_keys = self._ready_to_save()
        address, password = address.strip(), password.strip()
        if not address.startswith("https://"):
            raise BookkeepingError("The address starts with https://. Copy the whole address.")
        if len(password) < SHORTEST_PASSWORD:
            raise BookkeepingError(f"The password has {SHORTEST_PASSWORD} characters or more. Copy the whole password.")
        try:
            NoticeReceiver(address, password).waiting(0)
        except (ValueError, KeyError, TypeError) as error:  # another website answered, or a character no address has
            raise BookkeepingError(
                "That isn't where eBay's notices wait. Copy the whole address and the whole password again."
            ) from error
        with self._lock:
            own_keys.replace(self.service, {"address": address, "password": password})
            self._use_saved()
            audit.log(session, user, "connection.key", "connection", self.service, self.name)

    def _use(self, saved: dict[str, str]) -> None:
        if saved.get("address") and saved.get("password"):
            self.receiver = NoticeReceiver(saved["address"], saved["password"])
        else:
            self.receiver = self._from_settings
        self.changed(self.receiver)


def _environment(app_id: str) -> str:
    return ENVIRONMENTS[APP_ID_SHAPE.fullmatch(app_id).group(1)]


def _checked_app_id(typed: str) -> str:
    app_id = typed.strip()
    if not app_id:
        raise BookkeepingError("Paste the App ID first.")
    if CERT_ID_SHAPE.fullmatch(app_id):
        raise BookkeepingError("This looks like the Cert ID. You need the App ID, two lines above it.")
    if DEV_ID_SHAPE.fullmatch(app_id):
        raise BookkeepingError("This looks like the Dev ID. You need the App ID, one line above it.")
    if not APP_ID_SHAPE.fullmatch(app_id):
        raise BookkeepingError("This isn't the App ID. It has “-PRD-” in the middle. Copy the whole line.")
    return app_id


def _checked_cert_id(typed: str, app_id: str) -> str:
    cert_id = typed.strip()
    if not cert_id:
        raise BookkeepingError("Paste the Cert ID first.")
    if APP_ID_SHAPE.fullmatch(cert_id) and not CERT_ID_SHAPE.fullmatch(cert_id):
        raise BookkeepingError("This looks like the App ID. You need the Cert ID, two lines below it.")
    if DEV_ID_SHAPE.fullmatch(cert_id):
        raise BookkeepingError("This looks like the Dev ID. You need the Cert ID, one line below it.")
    shape = CERT_ID_SHAPE.fullmatch(cert_id)
    if not shape:
        raise BookkeepingError("This isn't the Cert ID. It begins with “PRD-”. Copy the whole line.")
    if ENVIRONMENTS[shape.group(1)] != _environment(app_id):
        raise BookkeepingError("The App ID and the Cert ID are from two different boxes. Copy both from “Production”.")
    return cert_id


def _checked_redirect_name(typed: str) -> str:
    name = typed.strip()
    if not name:
        raise BookkeepingError("Paste the RuName first.")
    if "://" in name or "/" in name:
        raise BookkeepingError("This is an address. You need the RuName above it, such as Example-Shop-Exampl-abcdef.")
    if APP_ID_SHAPE.fullmatch(name) or CERT_ID_SHAPE.fullmatch(name):
        raise BookkeepingError("This is one of the keys. You need the RuName, on the page “User Tokens”.")
    if not REDIRECT_NAME_SHAPE.fullmatch(name):
        raise BookkeepingError("This isn't the RuName. It has dashes in it and no spaces. Copy the whole name.")
    return name
