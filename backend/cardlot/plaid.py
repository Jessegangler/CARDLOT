"""The few Plaid calls the live bank feed needs (https://plaid.com/docs/api/). No business rules live here.

Plaid sits between CARDLOT and the bank: Jesse signs in to the bank on Plaid's own page (Hosted Link), and CARDLOT
only ever receives an access token, never the bank password.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from .errors import BookkeepingError

SANDBOX = "sandbox"  # pretend banks
BASE_URL_BY_ENVIRONMENT = {
    SANDBOX: "https://sandbox.plaid.com",
    "production": "https://production.plaid.com",
}
REQUEST_TIMEOUT_SECONDS = 30
TRANSACTIONS_PER_PAGE = 500
# Plaid's limit on how far back a new connection can fetch.
MAX_HISTORY_DAYS = 730
CLIENT_NAME = "CARDLOT"

SIGN_IN_REQUIRED = "ITEM_LOGIN_REQUIRED"
CHANGED_WHILE_READING = "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"
CONNECTION_FAILED = "CONNECTION_FAILED"

# Plaid's own words for these speak of CARDLOT's keys, which a business that only signs in never hears of (#463). What
# the one who types the keys reads is in services/plaid_keys.py.
ABOUT_OUR_KEYS = ("INVALID_API_KEYS", "UNAUTHORIZED_ENVIRONMENT")


class PlaidError(BookkeepingError):
    """Plaid refused a request or could not be reached. ``code`` is Plaid's error_code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class LinkPage:
    """A one-time Plaid page where Jesse signs in to the bank."""

    link_token: str
    url: str


class PlaidClient:
    def __init__(self, client_id: str, secret: str, environment: str, base_url: str | None = None) -> None:
        if environment not in BASE_URL_BY_ENVIRONMENT:
            raise ValueError(f"PLAID_ENV must be one of {', '.join(BASE_URL_BY_ENVIRONMENT)}, not {environment!r}.")
        self.environment = environment
        self.secret = secret
        self.client_id = client_id
        self._base_url = base_url or BASE_URL_BY_ENVIRONMENT[environment]

    def create_link_page(self, user_id: int, access_token: str | None, since: date) -> LinkPage:
        """A page to connect a bank or, given an ``access_token``, to sign in again on an existing connection."""
        body: dict[str, Any] = {
            "client_name": CLIENT_NAME,
            "country_codes": ["US"],
            "language": "en",
            "user": {"client_user_id": str(user_id)},
            "hosted_link": {},
        }
        if access_token:
            body["access_token"] = access_token
        else:
            days_back = (datetime.now(UTC).date() - since).days + 1  # never behind the business's own day in the US
            body["products"] = ["transactions"]
            body["transactions"] = {"days_requested": min(max(days_back, 1), MAX_HISTORY_DAYS)}
            body["account_filters"] = {"depository": {"account_subtypes": ["checking", "savings"]}}
        answer = self._post("/link/token/create", body)
        return LinkPage(answer["link_token"], answer["hosted_link_url"])

    def link_sessions(self, link_token: str) -> list[dict[str, Any]]:
        """Every time the page was opened, with what came of it. Empty until Jesse opens it."""
        return self._post("/link/token/get", {"link_token": link_token}).get("link_sessions") or []

    def exchange_public_token(self, public_token: str) -> str:
        return self._post("/item/public_token/exchange", {"public_token": public_token})["access_token"]

    def accounts(self, access_token: str) -> list[dict[str, Any]]:
        return self._post("/accounts/get", {"access_token": access_token})["accounts"]

    def bank_last_read_at(self, access_token: str) -> datetime | None:
        """When Plaid itself last reached the bank. None when it has not said yet, as on a new connection."""
        status = self._post("/item/get", {"access_token": access_token}).get("status") or {}
        read_at = (status.get("transactions") or {}).get("last_successful_update")
        return datetime.fromisoformat(read_at) if read_at else None

    def transactions_page(self, access_token: str, cursor: str) -> dict[str, Any]:
        """One page of what changed since ``cursor``: added, modified, removed, next_cursor, has_more."""
        body: dict[str, Any] = {
            "access_token": access_token,
            "count": TRANSACTIONS_PER_PAGE,
            # The bank's own wording: eBay's payout ID is in it (B7 D), and Plaid's cleaned-up name drops it.
            "options": {"include_original_description": True},
        }
        if cursor:
            body["cursor"] = cursor
        return self._post("/transactions/sync", body)

    def remove_item(self, access_token: str) -> None:
        self._post("/item/remove", {"access_token": access_token})

    def _post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        request = urllib.request.Request(
            self._base_url + path,
            data=json.dumps(body).encode(),
            headers={
                "Content-Type": "application/json",
                "PLAID-CLIENT-ID": self.client_id,
                "PLAID-SECRET": self.secret,
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise _refusal(error) from error
        except (OSError, ValueError) as error:
            raise PlaidError(CONNECTION_FAILED, "Could not reach Plaid. CARDLOT will try again by itself.") from error


def _refusal(error: urllib.error.HTTPError) -> PlaidError:
    try:
        details = json.load(error)
    except ValueError:
        details = {}
    code = details.get("error_code") or f"HTTP_{error.code}"
    if code == SIGN_IN_REQUIRED:
        return PlaidError(code, "The bank wants you to sign in again.")
    if code in ABOUT_OUR_KEYS:
        return PlaidError(code, "CARDLOT can't reach the banks now. Ask whoever runs this CARDLOT.")
    reason = details.get("display_message") or details.get("error_message") or "no reason given"
    return PlaidError(code, f"Plaid refused the request: {reason} ({code})")
