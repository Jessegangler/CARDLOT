"""The second step at sign-in (#438): a code from an authenticator app on a phone, or a printed recovery code.

The codes follow RFC 6238, with the settings every authenticator app knows. A copied database or backup opens nothing:
the app's secret is encrypted with a key kept in a file of its own in the data folder, and recovery codes are hashed.
After a restore on another computer that key is gone, and a recovery code still gets its owner in.

https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urlencode

import segno
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import RecoveryCode, SecondStep, User
from ..permissions import Permission, may
from . import token_cipher

KEY_FILE = "second-step.key"
PURPOSE = b"cardlot second step:"
SECRET_BYTES = 20  # RFC 4226's length for SHA-1
SECONDS = 30
DIGITS = 6
CLOCK_SLACK = 1  # one code earlier or later still counts, for a phone whose clock is a little off
RECOVERY_CODES = 10
RECOVERY_BYTES = 10  # 16 letters and digits: far too many to guess, even from their hashes
WRONG_CODE = "That code is wrong or was used already. Wait for the next one in your app, or use a recovery code."
OTHER_COMPUTER = (
    "CARDLOT was moved to another computer, so your app's codes don't work here. "
    "Use a recovery code, then set up the app again."
)


@dataclass(frozen=True)
class NewApp:
    """What someone needs to add CARDLOT to their authenticator app: a picture to scan, or the key to type."""

    key: str
    picture: str


def load_key(data_dir: Path | None) -> str:
    """The key that encrypts the secrets, made at the first start. Without a data folder (some tests) it isn't kept."""
    if data_dir is None:
        return secrets.token_hex()
    path = data_dir / KEY_FILE
    data_dir.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        # Written in full before it gets its name, so a power cut never leaves half a key.
        started = path.with_suffix(".new")
        started.unlink(missing_ok=True)
        with open(os.open(started, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
            file.write(secrets.token_hex())
        started.replace(path)
    return path.read_text().strip()


def is_required(user: User) -> bool:
    """For owners and anyone who sees the bank. Only asked online (deps.second_step_missing)."""
    return may(user, Permission.SEE_BOOKS) or may(user, Permission.PEOPLE) or may(user, Permission.ACCOUNT)


def is_on(session: Session, user: User) -> bool:
    found = session.get(SecondStep, user.id)
    return found is not None and found.secret is not None


def codes_left(session: Session, user: User) -> int:
    return session.scalar(select(func.count()).where(RecoveryCode.user_id == user.id))


def start(session: Session, key: str, user: User) -> NewApp:
    """A new secret to put in the app. The one from before, if any, works until ``confirm``."""
    secret = base64.b32encode(secrets.token_bytes(SECRET_BYTES)).decode()
    found = session.get(SecondStep, user.id)
    if found is None:
        found = SecondStep(user_id=user.id, last_used=0)
        session.add(found)
    found.new_secret = token_cipher.encrypt(PURPOSE, key, secret)
    label = quote(f"CARDLOT:{user.username}")
    link = f"otpauth://totp/{label}?{urlencode({'secret': secret, 'issuer': 'CARDLOT'})}"
    return NewApp(key=secret, picture=segno.make(link).svg_data_uri(scale=5, light="white"))


def confirm(session: Session, key: str, user: User, code: str) -> list[str]:
    """The first code from the app proves that it works, and switches the second step on. Answers the recovery codes,
    which are shown only now."""
    found = session.get(SecondStep, user.id)
    if found is None or found.new_secret is None:
        raise BookkeepingError("Start again: there is no new app to check this code for.")
    try:
        secret = token_cipher.decrypt(PURPOSE, key, found.new_secret)
    except token_cipher.InvalidToken as moved:
        raise BookkeepingError("Start again: CARDLOT was moved to another computer meanwhile.") from moved
    used = _half_minute_of(secret, _cleaned(code))
    if used is None:
        raise BookkeepingError("That code is wrong. Check that your phone's clock is right, and type the newest code.")
    found.secret, found.new_secret, found.last_used = found.new_secret, None, used
    audit.log(session, user, "user.second_step_on", "user", user.id)
    return _new_codes(session, user)


def new_codes(session: Session, user: User) -> list[str]:
    """Ten new recovery codes. The old ones stop working."""
    if not is_on(session, user):
        raise BookkeepingError("Set up your authenticator app first.")
    audit.log(session, user, "user.recovery_codes", "user", user.id)
    return _new_codes(session, user)


def check(session: Session, key: str, user: User, code: str) -> bool:
    """Refuses a wrong or used code. True when it was a recovery code. Each works once, also for two at the same
    moment: the database lets only one of them change the row."""
    typed = _cleaned(code)
    if len(typed) != DIGITS or not typed.isdecimal():
        _use_recovery_code(session, user, typed)
        return True
    found = session.get(SecondStep, user.id)
    try:
        secret = token_cipher.decrypt(PURPOSE, key, found.secret)
    except token_cipher.InvalidToken as moved:
        raise BookkeepingError(OTHER_COMPUTER) from moved
    used = _half_minute_of(secret, typed)
    if used is None or not _first_use(session, user, used):
        raise BookkeepingError(WRONG_CODE)
    return False


def switch_off(session: Session, user: User, by: User | None) -> None:
    """``by`` is None from the command line on the server (manage.py)."""
    session.execute(delete(SecondStep).where(SecondStep.user_id == user.id))
    session.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    audit.log(session, by, "user.second_step_off", "user", user.id, user.username)


def code_at(secret: str, half_minute: int) -> str:
    """RFC 6238, with SHA-1 because some apps know nothing else. Its weakness doesn't matter inside an HMAC."""
    digest = hmac.digest(base64.b32decode(secret), half_minute.to_bytes(8, "big"), "sha1")
    start_at = digest[-1] & 0x0F
    number = int.from_bytes(digest[start_at : start_at + 4], "big") & 0x7FFFFFFF
    return str(number % 10**DIGITS).zfill(DIGITS)


def _half_minute_of(secret: str, code: str) -> int | None:
    """Which half minute this code is for, if it is a recent one."""
    now = int(time.time()) // SECONDS
    for half_minute in range(now - CLOCK_SLACK, now + CLOCK_SLACK + 1):
        if hmac.compare_digest(code_at(secret, half_minute).encode(), code.encode()):
            return half_minute
    return None


def _first_use(session: Session, user: User, half_minute: int) -> bool:
    newer = update(SecondStep).where(SecondStep.user_id == user.id, SecondStep.last_used < half_minute)
    return session.execute(newer.values(last_used=half_minute)).rowcount == 1


def _use_recovery_code(session: Session, user: User, typed: str) -> None:
    this_one = delete(RecoveryCode).where(RecoveryCode.user_id == user.id, RecoveryCode.code_hash == _hash(typed))
    if session.execute(this_one).rowcount != 1:
        raise BookkeepingError(WRONG_CODE)
    audit.log(session, user, "user.recovery_code_used", "user", user.id, f"{codes_left(session, user)} left")


def _new_codes(session: Session, user: User) -> list[str]:
    session.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = [base64.b32encode(secrets.token_bytes(RECOVERY_BYTES)).decode().lower() for _ in range(RECOVERY_CODES)]
    session.add_all(RecoveryCode(user_id=user.id, code_hash=_hash(code)) for code in codes)
    return ["-".join(code[at : at + 4] for at in range(0, len(code), 4)) for code in codes]


def _cleaned(code: str) -> str:
    """As it was made, however it was typed: spaces, dashes and capitals don't count."""
    return "".join(code.split()).replace("-", "").lower()


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()
