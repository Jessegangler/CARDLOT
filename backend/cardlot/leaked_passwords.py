"""Is a new password on the public list of passwords from known break-ins? Asks Have I Been Pwned
(https://haveibeenpwned.com/API/v3#PwnedPasswords), which is free and needs no key.

The password never leaves this computer, and neither does its whole hash: only the hash's first five characters are
sent, the answer holds every leaked hash that starts with them, and the comparing is done here.
"""

from __future__ import annotations

import hashlib
import http.client
import logging
import urllib.request
from collections.abc import Callable

RANGE_URL = "https://api.pwnedpasswords.com/range/"
PREFIX_LENGTH = 5
TIMEOUT_SECONDS = 5

logger = logging.getLogger(__name__)

# Given a hash's first characters, answers "<rest of the hash>:<times seen>" lines.
Fetch = Callable[[str], str]


def have_i_been_pwned(prefix: str) -> str:
    # Padding makes every answer about as long, so its size gives nothing away. The extra lines count 0 times.
    request = urllib.request.Request(RANGE_URL + prefix, headers={"Add-Padding": "true", "User-Agent": "CARDLOT"})
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as answer:
        return answer.read().decode()


def is_leaked(password: str, fetch: Fetch | None = None) -> bool:
    """False too when the list can't be reached or read: being offline must not stop someone changing their password."""
    digest = hashlib.sha1(password.encode(), usedforsecurity=False).hexdigest().upper()
    prefix, rest = digest[:PREFIX_LENGTH], digest[PREFIX_LENGTH:]
    try:
        lines = (fetch or have_i_been_pwned)(prefix).splitlines()
    except (OSError, ValueError, http.client.HTTPException):  # the last: an answer that is cut off or garbled
        logger.warning("Could not check a new password against the list of leaked ones.")
        return False
    times_seen = dict(line.strip().split(":", 1) for line in lines if ":" in line)
    return times_seen.get(rest, "0") != "0"
