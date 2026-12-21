"""Encrypts the access tokens CARDLOT keeps for other services (the bank, eBay), so a copied database opens nothing.

The key comes from that service's own secret, which lives in the server's settings and never in the database.
"""

from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

__all__ = ["InvalidToken", "decrypt", "encrypt"]


def _cipher(purpose: bytes, secret: str) -> Fernet:
    digest = hashlib.sha256(purpose + secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(purpose: bytes, secret: str, token: str) -> str:
    return _cipher(purpose, secret).encrypt(token.encode()).decode()


def decrypt(purpose: bytes, secret: str, encrypted: str) -> str:
    """Raises InvalidToken when the secret has changed since."""
    return _cipher(purpose, secret).decrypt(encrypted.encode()).decode()
