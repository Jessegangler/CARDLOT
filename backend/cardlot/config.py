"""Runtime settings, read from environment variables.

CARDLOT_DATA_DIR    folder for the SQLite database, uploaded files and backups (default ./data)
CARDLOT_DB_URL      SQLAlchemy URL; defaults to SQLite inside the data folder.
                    PostgreSQL works too, e.g. postgresql+psycopg://user:pass@host/cardlot
CARDLOT_SIGN_IN     "off" (the default while we are testing): nobody sees the sign-in screen, and browsers on this
                    computer are signed in as the approver. "on": everyone signs in with a password. Turn it on
                    before go-live (docs/GO_LIVE.md).
PLAID_CLIENT_ID, PLAID_SECRET
                    keys for the live bank feed, from dashboard.plaid.com. Unset (the default) turns it off. Never
                    commit them. PLAID_SECRET also encrypts the saved bank tokens, so changing it means connecting
                    the bank again.
PLAID_ENV           "sandbox" (the default: Plaid's pretend banks) or "production" (the real bank)
EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_REDIRECT_NAME
                    keys for Sabo's selling assistant, from developer.ebay.com (the App ID, Cert ID and RuName).
                    Unset (the default) turns its eBay part off. Never commit them. EBAY_CLIENT_SECRET also encrypts
                    the saved eBay sign-in, so changing it means connecting eBay again.
EBAY_ENV            "sandbox" (the default: eBay's pretend site) or "production" (real listings)
ANTHROPIC_API_KEY   key that lets "Scan card" read a card's details from its picture, from platform.claude.com. Each
                    card read costs a little. Unset (the default) turns it off. Never commit it.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from .card_reader import CardReader
from .ebay import EbayClient
from .plaid import PlaidClient

# The business name shown at the top of the bookkeeping screens and on printed reports.
ORGANISATION_NAME = "JLJCARDLOT LLC"


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    db_url: str
    sign_in_required: bool = False
    plaid: PlaidClient | None = None
    ebay: EbayClient | None = None
    card_reader: CardReader | None = None

    @property
    def files_dir(self) -> Path:
        return self.data_dir / "files"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"


def load_settings() -> Settings:
    data_dir = Path(os.environ.get("CARDLOT_DATA_DIR", "data")).resolve()
    db_url = os.environ.get("CARDLOT_DB_URL") or f"sqlite:///{data_dir / 'cardlot.db'}"
    return Settings(
        data_dir=data_dir,
        db_url=db_url,
        sign_in_required=_load_sign_in_required(),
        plaid=_load_plaid(),
        ebay=_load_ebay(),
        card_reader=_load_card_reader(),
    )


def _load_sign_in_required() -> bool:
    value = os.environ.get("CARDLOT_SIGN_IN", "").strip().lower() or "off"
    if value not in ("on", "off"):
        # Guessing here could leave the books open when someone meant to lock them.
        raise ValueError(f'CARDLOT_SIGN_IN must be "on" or "off", not "{value}".')
    return value == "on"


def _load_plaid() -> PlaidClient | None:
    client_id = os.environ.get("PLAID_CLIENT_ID", "").strip()
    secret = os.environ.get("PLAID_SECRET", "").strip()
    if not client_id or not secret:
        return None
    return PlaidClient(client_id, secret, os.environ.get("PLAID_ENV", "").strip().lower() or "sandbox")


def _load_ebay() -> EbayClient | None:
    client_id = os.environ.get("EBAY_CLIENT_ID", "").strip()
    secret = os.environ.get("EBAY_CLIENT_SECRET", "").strip()
    redirect_name = os.environ.get("EBAY_REDIRECT_NAME", "").strip()
    if not client_id or not secret:
        return None
    return EbayClient(client_id, secret, redirect_name, os.environ.get("EBAY_ENV", "").strip().lower() or "sandbox")


def _load_card_reader() -> CardReader | None:
    api_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    return CardReader(api_key) if api_key else None
