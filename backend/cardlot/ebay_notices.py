"""Picks up eBay's account deletion notices from the receiver (receiver/, #462). No business rules live here.

eBay only sends them to a public https address, which this PC doesn't have. The receiver keeps them, and CARDLOT asks.
"""

from __future__ import annotations

import hashlib
import http.client
import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

from .errors import BookkeepingError

PATH_FOR_EBAY = "/ebay-closed-accounts"
SHORTEST_PASSWORD = 32
# The receiver makes the same token from the same password (receiver/src/index.js). Change both or neither.
TOKEN_PURPOSE = "cardlot ebay verification token|"
REQUEST_TIMEOUT_SECONDS = 30
HTTP_WRONG_PASSWORD = 401


@dataclass(frozen=True)
class Notice:
    id: int  # the receiver's number for it
    body: str  # exactly as eBay sent it: the signature is over these characters
    signature: str


class NoticeReceiver:
    def __init__(self, address: str, password: str) -> None:
        self._address = address.rstrip("/")
        self._password = password

    @property
    def address_for_ebay(self) -> str:
        return self._address + PATH_FOR_EBAY

    @property
    def verification_token(self) -> str:
        return hashlib.sha256((TOKEN_PURPOSE + self._password).encode()).hexdigest()

    def what_to_paste(self) -> str:
        return f"Address: {self.address_for_ebay}\nVerification token: {self.verification_token}"

    def waiting(self, after: int) -> list[Notice]:
        """The oldest notices numbered above ``after``, a page at a time. Empty when that was all."""
        answer = json.loads(self._ask("GET", f"/pick-up?after={after}"))
        return [Notice(notice["id"], notice["body"], notice["signature"]) for notice in answer["notices"]]

    def picked_up(self, ids: list[int]) -> None:
        """CARDLOT is done with these: the receiver deletes them."""
        self._ask("POST", "/picked-up", {"ids": ids})

    def _ask(self, method: str, path: str, body: dict[str, Any] | None = None) -> bytes:
        if not self._address.startswith("https://"):
            raise BookkeepingError("EBAY_NOTICES_URL must start with https://.")
        if len(self._password) < SHORTEST_PASSWORD:
            raise BookkeepingError(f"EBAY_NOTICES_PASSWORD must have at least {SHORTEST_PASSWORD} characters.")
        headers = {
            "Authorization": f"Bearer {self._password}",
            "Content-Type": "application/json",
            "User-Agent": "CARDLOT",
        }
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self._address + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code == HTTP_WRONG_PASSWORD:
                raise BookkeepingError("The receiver and CARDLOT don't have the same password.") from error
            raise BookkeepingError(f"The receiver of eBay's notices answered with error {error.code}.") from error
        except (OSError, http.client.HTTPException) as error:
            raise BookkeepingError("CARDLOT can't reach the receiver of eBay's notices.") from error
