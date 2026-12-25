"""Encrypts what a copied database must not give away: the saved sign-ins to eBay and the bank, and the secrets of the
second step at sign-in. The keys are never in the database.

The saved sign-ins use CARDLOT's own key (sign_in_keys.py). Until #584 they were locked with eBay's or Plaid's secret,
so changing that disconnected everyone. Those from before still open with it, and are moved over at the next start.
"""

from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from ..sign_in_keys import SignInKeys

__all__ = ["InvalidToken", "decrypt", "encrypt", "lock_again", "lock_sign_in", "open_sign_in"]


def _cipher(purpose: bytes, secret: str) -> Fernet:
    digest = hashlib.sha256(purpose + secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(purpose: bytes, secret: str, token: str) -> str:
    return _cipher(purpose, secret).encrypt(token.encode()).decode()


def decrypt(purpose: bytes, secret: str, encrypted: str) -> str:
    """Raises InvalidToken when the secret has changed since."""
    return _cipher(purpose, secret).decrypt(encrypted.encode()).decode()


def lock_sign_in(keys: SignInKeys, purpose: bytes, token: str) -> str:
    return encrypt(purpose, keys.newest(), token)


def open_sign_in(keys: SignInKeys, purpose: bytes, service_secret: str, locked: str) -> str:
    """``service_secret`` is eBay's or Plaid's, for a sign-in from before CARDLOT had its own key. Raises InvalidToken
    when none of them fits, as after a restore on another computer."""
    for key in (*keys.all(), service_secret):
        try:
            return decrypt(purpose, key, locked)
        except InvalidToken:
            continue
    raise InvalidToken


def lock_again(keys: SignInKeys, purpose: bytes, service_secret: str, locked: str) -> str:
    """The same sign-in, locked with the newest key. One that has it already, or that no key opens, stays as it is."""
    if any(_opens(purpose, newest, locked) for newest in keys.all()[:1]):
        return locked
    try:
        token = open_sign_in(keys, purpose, service_secret, locked)
    except InvalidToken:
        return locked
    return lock_sign_in(keys, purpose, token)


def _opens(purpose: bytes, key: str, locked: str) -> bool:
    try:
        decrypt(purpose, key, locked)
    except InvalidToken:
        return False
    return True
