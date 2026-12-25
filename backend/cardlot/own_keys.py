"""CARDLOT's own keys for outside services, typed on the Connections page (#440).

They are kept in one small file, outside the database, the data folder and every backup, because they unlock the
sign-ins saved there. On Windows, Windows itself encrypts the file for the person CARDLOT runs as (DPAPI), so a copy
of it opens nothing on another PC. Elsewhere only the user CARDLOT runs as can read it, like the server's settings.env.

Nothing here ever puts a key in an error or a log.
"""

from __future__ import annotations

import ctypes
import json
import logging
import os
import sys
import threading
from pathlib import Path

from .errors import BookkeepingError

FILE_NAME = "own-keys"
ONLY_THE_OWNER = 0o600
NEVER_ASK_A_PERSON = 0x1  # CRYPTPROTECT_UI_FORBIDDEN: a server has nobody to answer a window

logger = logging.getLogger(__name__)


class OwnKeys:
    """What is saved for each service, such as ``{"youtube": {"key": "...", "channel": "@..."}}``."""

    def __init__(self, folder: Path) -> None:
        self._file = folder / FILE_NAME
        self._lock = threading.Lock()

    def of(self, service: str) -> dict[str, str]:
        with self._lock:
            return dict(self._read().get(service, {}))

    def save(self, service: str, **values: str) -> None:
        """Adds to what is saved for the service, or replaces it."""
        with self._lock:
            saved = self._read()
            saved[service] = {**saved.get(service, {}), **values}
            self._write(saved)

    def forget(self, service: str) -> None:
        with self._lock:
            saved = self._read()
            if saved.pop(service, None) is not None:
                self._write(saved)

    def _read(self) -> dict[str, dict[str, str]]:
        """Nothing when the file can't be opened, as after a move to another PC: the page then asks for the keys
        again, and CARDLOT still starts."""
        if not self._file.exists():
            return {}
        try:
            return json.loads(_unlocked(self._file.read_bytes()))
        except (OSError, ValueError):
            logger.warning("The saved keys can't be opened on this computer. Enter them again on Connections.")
            return {}

    def _write(self, saved: dict[str, dict[str, str]]) -> None:
        """Beside the old file first, so a power cut never leaves half a file."""
        unfinished = self._file.with_suffix(".new")
        try:
            self._file.parent.mkdir(parents=True, exist_ok=True)
            unfinished.unlink(missing_ok=True)
            handle = os.open(unfinished, os.O_WRONLY | os.O_CREAT | os.O_EXCL, ONLY_THE_OWNER)
            with os.fdopen(handle, "wb") as file:
                file.write(_locked(json.dumps(saved).encode()))
            unfinished.replace(self._file)
        except OSError as error:
            raise BookkeepingError(
                "CARDLOT couldn't save the key on the computer it runs on, so nothing was saved. Try again."
            ) from error


def _locked(plain: bytes) -> bytes:
    return _ask_windows("CryptProtectData", plain) if sys.platform == "win32" else plain


def _unlocked(locked: bytes) -> bytes:
    return _ask_windows("CryptUnprotectData", locked) if sys.platform == "win32" else locked


class _Blob(ctypes.Structure):
    """Windows' DATA_BLOB."""

    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.c_void_p)]


def _ask_windows(function: str, given: bytes) -> bytes:
    """https://learn.microsoft.com/windows/win32/api/dpapi/ Both functions take the same seven arguments."""
    ask = getattr(ctypes.WinDLL("crypt32", use_last_error=True), function)
    ask.argtypes = [
        ctypes.POINTER(_Blob),
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_uint32,
        ctypes.POINTER(_Blob),
    ]
    ask.restype = ctypes.c_int
    free = ctypes.WinDLL("kernel32").LocalFree
    free.argtypes, free.restype = [ctypes.c_void_p], ctypes.c_void_p

    buffer = ctypes.create_string_buffer(given, len(given))
    source, answer = _Blob(len(given), ctypes.addressof(buffer)), _Blob()
    if not ask(ctypes.byref(source), None, None, None, None, NEVER_ASK_A_PERSON, ctypes.byref(answer)):
        raise OSError(ctypes.get_last_error(), "Windows could not lock or unlock the saved keys")
    try:
        return ctypes.string_at(answer.data, answer.size)
    finally:
        free(answer.data)
