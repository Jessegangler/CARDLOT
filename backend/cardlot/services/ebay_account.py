"""The business's eBay account: signing in once, and the policies and ship-from place every listing uses."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import urllib.parse
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..ebay import (
    BASIC_SIGN_IN_SCOPES,
    SCOPE_IDENTITY,
    SIGN_IN_AGAIN,
    SIGN_IN_SCOPES,
    SIGN_IN_WITHOUT_CANCELLING,
    SIGN_IN_WITHOUT_CLAIMS,
    EbayClient,
    EbayError,
)
from ..errors import BookkeepingError
from ..models import EbayConnection, EbaySignIn, User, as_utc, utcnow
from ..permissions import Permission, require
from ..sign_in_keys import KeyFileProblem, keys_of
from . import token_cipher

TOKEN_KEY_PURPOSE = b"cardlot ebay refresh token|"
SIGN_IN_COUNTS_FOR = timedelta(hours=1)
LOCATION_KEY = "cardlot"
US_ZIP_DIGITS = 5
KEY_FILE_PROBLEM = "KEY_FILE_PROBLEM"
UNREADABLE_SIGN_IN = (
    "CARDLOT can't open the saved eBay sign-in, for example because it was moved to another computer. "
    "Connect eBay again."
)


@dataclass(frozen=True)
class PolicyChoice:
    id: str
    name: str


@dataclass(frozen=True)
class ListingChoices:
    """What the seller has saved on eBay to pick from."""

    payment: list[PolicyChoice]
    returns: list[PolicyChoice]
    shipping: list[PolicyChoice]
    usual_shipping_id: str  # what every listing uses unless another is picked; "" before it is chosen
    has_location: bool


def connection(session: Session, ebay: EbayClient) -> EbayConnection | None:
    """The sign-in for the site the server is set to: a pretend-site sign-in is no use on the real one."""
    return session.scalars(select(EbayConnection).where(EbayConnection.environment == ebay.environment)).first()


def is_ready(connected: EbayConnection | None) -> bool:
    return connected is not None and all(
        (
            connected.payment_policy_id,
            connected.return_policy_id,
            connected.fulfillment_policy_id,
            connected.location_key,
        )
    )


# eBay sends the browser back with error=invalid_scope when CARDLOT's keys lack one of the permissions asked for.
REFUSED_SCOPES = (
    "eBay refused the sign-in because CARDLOT's eBay keys don't have one of the extra permissions yet "
    "(orders, payouts, messages, cancelling orders, claims for lost mail or seeing your listings). Add them to the "
    "keys on eBay's developer site, under Application Keys, and connect again. Or connect without the claims for "
    "lost mail (#318): only those and matching the listings you already have (#474) are left "
    "out. Or connect without cancelling orders: those are then "
    "cancelled on eBay's own page (#231). Or connect with listing only: listing works, and orders, "
    "payouts and messages stay by hand (see #227)."
)


def sign_in_url(
    session: Session,
    ebay: EbayClient,
    user: User,
    basic: bool = False,
    without_cancelling: bool = False,
    without_claims: bool = False,
) -> str:
    """Asks for every permission at once (SIGN_IN_SCOPES), so Jesse signs in only once. ``basic`` asks only for what
    listing needs, for when eBay refused the full sign-in because CARDLOT's keys lack one of the others.
    ``without_claims`` leaves out only the newest permissions, to see claims for lost mail and the seller's own
    listings, and ``without_cancelling`` leaves out those and the permission to cancel orders."""
    require(user, "connect eBay", Permission.CONNECT)
    full = SIGN_IN_WITHOUT_CLAIMS if without_claims else SIGN_IN_SCOPES
    if without_cancelling:
        full = SIGN_IN_WITHOUT_CANCELLING
    return ebay.sign_in_url(_new_code(session, user), BASIC_SIGN_IN_SCOPES if basic else full)


def finish_sign_in(session: Session, ebay: EbayClient, user: User, address: str) -> EbayConnection:
    """``address`` is where eBay sent the browser after signing in. Online that is a page of CARDLOT, which passes it on
    by itself. eBay only takes an https page, which an app on this computer does not have, so there a person pastes
    the address in."""
    require(user, "connect eBay", Permission.CONNECT)
    answer = urllib.parse.parse_qs(urllib.parse.urlsplit(address.strip()).query)
    code, state = answer.get("code", [""])[0], answer.get("state", [""])[0]
    if answer.get("error", [""])[0] == "invalid_scope":
        raise BookkeepingError(REFUSED_SCOPES)
    if not code:
        raise BookkeepingError("That address has no eBay sign-in in it. Copy the whole address after you click Agree.")
    _use_code(session, user, state)
    refresh = ebay.exchange_code(code)
    ebay_user_id = ebay.signed_in_user(ebay.seller_token(refresh, (SCOPE_IDENTITY,)))
    encrypted = token_cipher.lock_sign_in(keys_of(session), TOKEN_KEY_PURPOSE, refresh)
    connected = connection(session, ebay)
    if connected is None:
        connected = EbayConnection(environment=ebay.environment, refresh_token_encrypted=encrypted)
        session.add(connected)
    connected.refresh_token_encrypted, connected.connected_at = encrypted, utcnow()
    connected.ebay_user_id = ebay_user_id
    session.flush()
    audit.log(session, user, "ebay.connect", "ebay", connected.id, ebay.environment)
    return connected


def forget_sign_in(session: Session, user: User | None = None) -> None:
    """A person disconnects eBay, or the business leaves CARDLOT (no ``user``)."""
    for connected in session.scalars(select(EbayConnection)):
        session.delete(connected)
        audit.log(session, user, "ebay.disconnect", "ebay", connected.id)


def refresh_token(session: Session, ebay: EbayClient) -> str:
    connected = connection(session, ebay)
    if connected is None:
        raise BookkeepingError("eBay is not connected yet.")
    try:
        return token_cipher.open_sign_in(
            keys_of(session), TOKEN_KEY_PURPOSE, ebay.client_secret, connected.refresh_token_encrypted
        )
    except token_cipher.InvalidToken as error:
        raise EbayError(SIGN_IN_AGAIN, UNREADABLE_SIGN_IN) from error
    except KeyFileProblem as error:
        raise EbayError(KEY_FILE_PROBLEM, str(error)) from error


def lock_with_newest_key(session: Session, ebay: EbayClient) -> None:
    """At every start: moves over a sign-in from before CARDLOT had its own key, or from before the newest one."""
    for connected in session.scalars(select(EbayConnection)):
        connected.refresh_token_encrypted = token_cipher.lock_again(
            keys_of(session), TOKEN_KEY_PURPOSE, ebay.client_secret, connected.refresh_token_encrypted
        )


def seller_token(session: Session, ebay: EbayClient) -> str:
    return ebay.seller_token(refresh_token(session, ebay))


def listing_choices(session: Session, ebay: EbayClient) -> ListingChoices:
    token = seller_token(session, ebay)

    def choices(kind: str) -> list[PolicyChoice]:
        return [PolicyChoice(policy[f"{kind}PolicyId"], policy["name"]) for policy in ebay.policies(token, kind)]

    return ListingChoices(
        payment=choices("payment"),
        returns=choices("return"),
        shipping=choices("fulfillment"),
        usual_shipping_id=connection(session, ebay).fulfillment_policy_id,
        has_location=bool(ebay.locations(token)),
    )


def save_listing_settings(
    session: Session, ebay: EbayClient, user: User, *, payment: str, returns: str, shipping: str, zip_code: str
) -> EbayConnection:
    """``zip_code`` is where cards ship from. It is only needed when eBay has no location saved yet."""
    require(user, "change the eBay listing settings", Permission.BUSINESS)
    token = seller_token(session, ebay)
    connected = connection(session, ebay)
    locations = ebay.locations(token)
    if locations:
        connected.location_key = locations[0]["merchantLocationKey"]
    else:
        if len(zip_code) != US_ZIP_DIGITS or not zip_code.isdigit():
            raise BookkeepingError("Enter the 5-digit ZIP code the cards ship from.")
        ebay.create_location(token, LOCATION_KEY, zip_code)
        connected.location_key = LOCATION_KEY
    connected.payment_policy_id = payment
    connected.return_policy_id = returns
    connected.fulfillment_policy_id = shipping
    audit.log(session, user, "ebay.settings", "ebay", connected.id)
    return connected


def _new_code(session: Session, user: User) -> str:
    code = secrets.token_urlsafe(32)
    session.merge(EbaySignIn(user_id=user.id, code_hash=_hash(code), made_at=utcnow()))
    return code


def _use_code(session: Session, user: User, code: str) -> None:
    """Without this a stranger's link could connect CARDLOT to the stranger's eBay account, and someone who works at two
    businesses could connect the wrong one. Commits, so a code never works twice, whatever goes wrong after."""
    waiting = session.get(EbaySignIn, user.id)
    if waiting is None or not hmac.compare_digest(waiting.code_hash, _hash(code)):
        raise BookkeepingError(
            "That address is from another sign-in, or from another of your businesses. Click Connect eBay and try "
            "again."
        )
    in_time = utcnow() - as_utc(waiting.made_at) <= SIGN_IN_COUNTS_FOR
    session.delete(waiting)
    session.commit()
    if not in_time:
        raise BookkeepingError("That took too long. Click Connect eBay and try again.")


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()
