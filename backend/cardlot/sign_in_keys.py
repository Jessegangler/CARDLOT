"""CARDLOT's own key for the saved sign-ins to eBay and the bank (#584).

It is in a file of its own, outside the database, the data folder and every backup (``CARDLOT_KEY_DIR`` in config.py),
so a copy of those opens nothing. eBay's and Plaid's secrets are something else and can change without harm.

The file has one key per line, the newest first. New sign-ins are locked with the newest. The older ones stay, for
sign-ins locked before the newest was made, also those in an old backup. The file is read each time it is needed, so
a key added with ``python -m cardlot.manage new-sign-in-key`` counts at once.
"""

from __future__ import annotations

import secrets
import threading
from pathlib import Path

from sqlalchemy.orm import Session

from .errors import BookkeepingError
from .whole_files import write_whole

KEY_FILE = "sign-ins.key"
SESSION_INFO = "sign_in_keys"  # where db.make_session_factory puts them


class KeyFileProblem(BookkeepingError):
    """The file is there but can't be read, or a new key can't be saved."""


class SignInKeys:
    def __init__(self, key_dir: Path | None) -> None:
        """Without a folder (some tests, and commands that open no sign-in) the keys are not kept."""
        self._path = key_dir / KEY_FILE if key_dir else None
        self._not_kept: list[str] = []
        self._lock = threading.Lock()

    def all(self) -> list[str]:
        """The newest first. Empty until the first sign-in is saved."""
        if self._path is None:
            return list(self._not_kept)
        try:
            return self._path.read_text(encoding="utf-8").split()
        except FileNotFoundError:
            return []
        except (OSError, ValueError) as error:
            raise KeyFileProblem(f"CARDLOT can't read its key for the saved sign-ins in {self._path}.") from error

    def newest(self) -> str:
        """The key for a new sign-in, made the first time."""
        with self._lock:
            keys = self.all()
            return keys[0] if keys else self._add(keys)

    def add(self) -> None:
        with self._lock:
            self._add(self.all())

    def _add(self, keys: list[str]) -> str:
        new = secrets.token_hex()
        if self._path is None:
            self._not_kept = [new, *keys]
            return new
        try:
            write_whole(self._path, "\n".join([new, *keys]) + "\n")
        except OSError as error:
            raise KeyFileProblem(f"CARDLOT can't save its key for the saved sign-ins in {self._path}.") from error
        return new


def keys_of(session: Session) -> SignInKeys:
    return session.info[SESSION_INFO]
