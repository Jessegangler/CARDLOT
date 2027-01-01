"""Runtime settings, read from environment variables.

CARDLOT_DATA_DIR    folder for the SQLite database, uploaded files and backups (default ./data)
CARDLOT_DB_URL      SQLAlchemy URL; defaults to SQLite inside the data folder.
                    PostgreSQL works too, e.g. postgresql+psycopg://user:pass@host/cardlot
CARDLOT_BACKUP_DIR  a second folder for the automatic backups, such as a private OneDrive or Google Drive folder that
                    syncs by itself (docs/GO_LIVE.md). It must exist already, outside the data folder and the repo.
                    Unset (the default): every backup is on this one computer.
CARDLOT_KEY_DIR     where CARDLOT keeps its own key for the saved eBay and bank sign-ins (sign_in_keys.py), and the keys
                    typed on the Connections page (own_keys.py). It must be outside the data folder, the backups and
                    the repo, so a copy of those opens nothing. The default is a folder of
                    this computer's user: %LOCALAPPDATA%\\CARDLOT on Windows, else ~/.config/cardlot.
CARDLOT_SIGN_IN     "off" (the default while we are testing): nobody sees the sign-in screen, and browsers on this
                    computer are signed in as the approver. "on": everyone signs in with a password. Turn it on
                    before go-live (docs/GO_LIVE.md).
CARDLOT_ONLINE      "on" for a CARDLOT on the internet (docs/ONLINE.md): it refuses to start unless CARDLOT_SIGN_IN is
                    "on" too, and restarts itself for a restore. "off" is the default.
CARDLOT_BUSINESS    this business's number on a server that holds several. Unset where it is the only one.
CARDLOT_ADDRESS     where people open CARDLOT, such as https://cards.example.com, for the links it emails. The default
                    is this computer's own, http://localhost:5173.
CARDLOT_MAIL_HOST, CARDLOT_MAIL_PORT, CARDLOT_MAIL_USERNAME, CARDLOT_MAIL_PASSWORD, CARDLOT_MAIL_FROM
                    the SMTP details of a mail service, for "Forgot your password?". Port 587 is the default. Without
                    all of the others no email is sent. Never commit them.
CARDLOT_HELP_EMAIL  where questions from Help › "Ask us" go. It takes the mail service above too. Without both,
                    Help doesn't offer it.
CARDLOT_HELP_ANSWER_TIME
                    how soon you answer those, in words that follow "We answer within", such as "2 business days". It
                    is a promise to customers. Unset: Help promises nothing.
CARDLOT_WATCH_PASSWORD
                    on a server with a front desk: what the watcher at another company asks with whether everything
                    works (watcher/README.md), 32 characters or more. Unset: nobody can ask. Never commit it.
CARDLOT_PRACTICE_COPY
                    "on" makes this the practice copy (scripts/start-practice-copy.bat): it keeps to its own data
                    folder, says "Practice copy" on every page, and ignores CARDLOT_DB_URL and every key below, so it
                    cannot reach the real books, the bank or a shop. "off" is the default.
PLAID_CLIENT_ID, PLAID_SECRET
                    keys for the live bank feed, from dashboard.plaid.com. Unset (the default) turns it off. Never
                    commit them. These, eBay's keys and EBAY_NOTICES_* can also be typed on the Connections page, which
                    wins, except for one of several businesses on a server.
PLAID_ENV           "sandbox" (the default: Plaid's pretend banks) or "production" (the real bank)
EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_REDIRECT_NAME
                    keys for Sabo's selling assistant, from developer.ebay.com (the App ID, Cert ID and RuName).
                    Unset (the default) turns its eBay part off. Never commit them.
EBAY_ENV            "sandbox" (the default: eBay's pretend site) or "production" (real listings)
EBAY_NOTICES_URL, EBAY_NOTICES_PASSWORD
                    where eBay's account deletion notices wait for CARDLOT (receiver/README.md), and the password to
                    pick them up. The password has 32 characters or more. Unset (the default): nothing is picked up,
                    and eBay keeps the production keys off. Never commit the password.
YOUTUBE_API_KEY, YOUTUBE_CHANNEL
                    a Google key for the YouTube Data API and the channel's @name, for Performance > Marketing.
                    Unset (the default) leaves the YouTube boxes empty. Never commit the key. One entered on the
                    Connections page is used in its place.
WHATNOT_API_TOKEN   a Whatnot personal access token that can only read shows and reports, for the same page.
                    Unset (the default) leaves the Whatnot box empty. Never commit it. One entered on the
                    Connections page is used in its place.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from .ebay import EbayClient
from .ebay_notices import NoticeReceiver
from .help_desk import HelpDesk
from .mailer import Mailer
from .marketing_sources import WhatnotClient, YouTubeClient
from .plaid import PlaidClient

OWN_ADDRESS = "http://localhost:5173"
DEFAULT_MAIL_PORT = 587
SHORTEST_WATCH_PASSWORD = 32
REPO_DIR = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    db_url: str
    sign_in_required: bool = False
    second_backup_dir: Path | None = None
    key_dir: Path | None = None
    plaid: PlaidClient | None = None
    ebay: EbayClient | None = None
    notice_receiver: NoticeReceiver | None = None
    whatnot: WhatnotClient | None = None
    youtube: YouTubeClient | None = None
    practice_copy: bool = False
    address: str = OWN_ADDRESS
    mailer: Mailer | None = None
    help_desk: HelpDesk | None = None
    online: bool = False
    business_id: str = ""

    @property
    def files_dir(self) -> Path:
        return self.data_dir / "files"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"


def load_settings() -> Settings:
    data_dir = Path(os.environ.get("CARDLOT_DATA_DIR", "data")).resolve()
    own_db_url = f"sqlite:///{data_dir / 'cardlot.db'}"
    sign_in_required = _load_on_or_off("CARDLOT_SIGN_IN")
    online = _load_on_or_off("CARDLOT_ONLINE")
    if online and not sign_in_required:
        raise ValueError("CARDLOT_ONLINE is on, so CARDLOT_SIGN_IN must be on too, or anyone could open the books.")
    if _load_on_or_off("CARDLOT_PRACTICE_COPY"):
        return Settings(data_dir=data_dir, db_url=own_db_url, sign_in_required=sign_in_required, practice_copy=True)
    business_id = os.environ.get("CARDLOT_BUSINESS", "").strip()
    second_backup_dir = _load_second_backup_dir(data_dir, business_id)
    mailer = _load_mailer()
    return Settings(
        data_dir=data_dir,
        db_url=os.environ.get("CARDLOT_DB_URL") or own_db_url,
        sign_in_required=sign_in_required,
        second_backup_dir=second_backup_dir,
        key_dir=_load_key_dir(data_dir, second_backup_dir),
        plaid=_load_plaid(),
        ebay=_load_ebay(),
        # Of several businesses the front desk picks the notices up, for all of them.
        notice_receiver=None if business_id else _load_notice_receiver(),
        whatnot=_load_whatnot(),
        youtube=_load_youtube(business_id),
        address=_load_address(),
        mailer=mailer,
        help_desk=_load_help_desk(mailer),
        online=online,
        business_id=business_id,
    )


@dataclass(frozen=True)
class DeskSettings:
    address: str
    mailer: Mailer | None
    notice_receiver: NoticeReceiver | None = None
    watch_password: str = ""


def load_desk_settings() -> DeskSettings:
    """What the front desk of a server needs (front_desk/app.py)."""
    return DeskSettings(_load_address(), _load_mailer(), _load_notice_receiver(), _load_watch_password())


def _load_address() -> str:
    return os.environ.get("CARDLOT_ADDRESS", "").strip() or OWN_ADDRESS


def _load_on_or_off(name: str) -> bool:
    value = os.environ.get(name, "").strip().lower() or "off"
    if value not in ("on", "off"):
        # Guessing here could leave the books open when someone meant to lock them.
        raise ValueError(f'{name} must be "on" or "off", not "{value}".')
    return value == "on"


def _load_second_backup_dir(data_dir: Path, business_id: str) -> Path | None:
    value = os.environ.get("CARDLOT_BACKUP_DIR", "").strip()
    if not value:
        return None
    folder = Path(value).expanduser().resolve()
    # Bank and buyer details would be one commit away from the public repo, or the "second" copy on top of the first.
    for taken, name in ((REPO_DIR, "the CARDLOT code folder"), (data_dir, "the data folder")):
        if folder.is_relative_to(taken):
            raise ValueError(f"CARDLOT_BACKUP_DIR must be outside {name}: {folder}")
    if business_id and folder.is_dir():
        # All businesses of a server have the same settings. In one folder they would clear out each other's backups.
        folder = folder / business_id
        folder.mkdir(exist_ok=True)
    return folder


def _load_key_dir(data_dir: Path, second_backup_dir: Path | None) -> Path:
    value = os.environ.get("CARDLOT_KEY_DIR", "").strip()
    folder = (Path(value).expanduser() if value else _usual_key_dir()).resolve()
    for taken in (REPO_DIR, data_dir, second_backup_dir):
        if taken is not None and folder.is_relative_to(taken):
            raise ValueError(
                f"CARDLOT's key would be kept in {folder}, inside {taken}, where a copy could give it away. "
                "Set CARDLOT_KEY_DIR to a folder outside it."
            )
    return folder


def _usual_key_dir() -> Path:
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "CARDLOT"
    return Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "cardlot"


def _load_mailer() -> Mailer | None:
    host, username, password, sender = (
        os.environ.get(f"CARDLOT_MAIL_{name}", "").strip() for name in ("HOST", "USERNAME", "PASSWORD", "FROM")
    )
    if not (host and username and password and sender):
        return None
    port = int(os.environ.get("CARDLOT_MAIL_PORT", "").strip() or DEFAULT_MAIL_PORT)
    return Mailer(host, port, username, password, sender)


def _load_help_desk(mailer: Mailer | None) -> HelpDesk | None:
    email = os.environ.get("CARDLOT_HELP_EMAIL", "").strip()
    if mailer is None or not email:
        return None
    return HelpDesk(mailer, email, os.environ.get("CARDLOT_HELP_ANSWER_TIME", "").strip())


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


def _load_notice_receiver() -> NoticeReceiver | None:
    address = os.environ.get("EBAY_NOTICES_URL", "").strip()
    password = os.environ.get("EBAY_NOTICES_PASSWORD", "").strip()
    return NoticeReceiver(address, password) if address and password else None


def _load_watch_password() -> str:
    password = os.environ.get("CARDLOT_WATCH_PASSWORD", "").strip()
    if password and len(password) < SHORTEST_WATCH_PASSWORD:
        raise ValueError(f"CARDLOT_WATCH_PASSWORD must have at least {SHORTEST_WATCH_PASSWORD} characters.")
    return password


def _load_whatnot() -> WhatnotClient | None:
    token = os.environ.get("WHATNOT_API_TOKEN", "").strip()
    return WhatnotClient(token) if token else None


def _load_youtube(business_id: str) -> YouTubeClient | None:
    """One of several businesses gets the key without a channel: it types its own (#463)."""
    api_key = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if business_id:
        return YouTubeClient(api_key, "") if api_key else None
    channel = os.environ.get("YOUTUBE_CHANNEL", "").strip()
    return YouTubeClient(api_key, channel) if api_key and channel else None
