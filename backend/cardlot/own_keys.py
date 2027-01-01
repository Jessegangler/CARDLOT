"""The keys to outside services that a person types on the Connections page (#440).

They are in one file next to CARDLOT's own key for the saved sign-ins (sign_in_keys.py), in ``CARDLOT_KEY_DIR``:
outside the database, the data folder and every backup. On Windows, Windows itself encrypts the file for the person
CARDLOT runs as (DPAPI), so a copy opens nothing on another PC. Elsewhere only the user CARDLOT runs as can read it.

Nothing here ever puts a key in an error or a log.
"""

from __future__ import annotations

import base64
import ctypes
import json
import logging
import sys
import threading
from pathlib import Path

from .errors import BookkeepingError
from .whole_files import write_whole

FILE_NAME = "services.keys"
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

    def replace(self, service: str, values: dict[str, str]) -> None:
        """What was saved for the service before is gone."""
        with self._lock:
            self._write({**self._read(), service: values})

    def forget(self, service: str) -> None:
        with self._lock:
            saved = self._read()
            if saved.pop(service, None) is not None:
                self._write(saved)

    def _read(self) -> dict[str, dict[str, str]]:
        """Nothing when what is in the file can't be opened, as after a move to another PC: the page then asks for the
        keys again. A file that can't be read at all is a problem to solve first: saving over it would lose keys."""
        try:
            return json.loads(_unlocked(self._file.read_text(encoding="utf-8")))
        except FileNotFoundError:
            return {}
        except OSError as error:
            raise BookkeepingError(f"CARDLOT can't read its keys to other services in {self._file}.") from error
        except ValueError:
            logger.warning("The saved keys can't be opened on this computer. Enter them again on Connections.")
            return {}

    def _write(self, saved: dict[str, dict[str, str]]) -> None:
        try:
            write_whole(self._file, _locked(json.dumps(saved)))
        except (OSError, ValueError) as error:  # ValueError: Windows wouldn't encrypt it
            raise BookkeepingError(f"CARDLOT can't save its keys to other services in {self._file}.") from error


def _locked(plain: str) -> str:
    if sys.platform != "win32":
        return plain
    return base64.b64encode(_ask_windows("CryptProtectData", plain.encode())).decode()


def _unlocked(locked: str) -> str:
    if sys.platform != "win32":
        return locked
    return _ask_windows("CryptUnprotectData", base64.b64decode(locked)).decode()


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
        raise ValueError(f"Windows could not lock or unlock the saved keys (error {ctypes.get_last_error()})")
    try:
        return ctypes.string_at(answer.data, answer.size)
    finally:
        free(answer.data)
