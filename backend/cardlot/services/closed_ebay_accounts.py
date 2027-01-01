"""When someone closes their eBay account, CARDLOT deletes what it holds about them (#462).

eBay's rules: https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion. Its notices wait at the
receiver (receiver/), and CARDLOT picks them up at the start and every hour. Only a notice with eBay's own signature
counts: a false one is thrown away.

* A buyer: nothing about them is kept, also not in the payout files people drop in (uploads.keep_copy).
* The connected seller: their sign-in and listing numbers go. The books stay, because tax law asks for them.

docs/EBAY_CLOSED_ACCOUNTS.md lists exactly what goes and what stays. Keep it true: the privacy policy uses it (#448).
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import re
import threading
from datetime import UTC, datetime
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..db import session_scope
from ..ebay import SCOPE_IDENTITY, EbayClient, EbayError, NoticeKey
from ..ebay_notices import Notice, NoticeReceiver
from ..errors import BookkeepingError
from ..models import Card, CardStatus, EbayConnection, EbayListing, EbaySkippedListing, StillLiveOnEbay, utcnow
from . import ebay_account, ebay_health, notifications, sabo_watches

PICK_UP_EVERY_SECONDS = 60 * 60
TOPIC = "MARKETPLACE_ACCOUNT_DELETION"
KEY_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
# Anyone can send the receiver a false notice with a made-up key. Asking eBay about each would use up our calls.
MOST_KEYS_PER_ROUND = 20
DIGESTS = {"SHA1": hashes.SHA1, "SHA256": hashes.SHA256}
# One small file per closed account, named by a hash of eBay's id. Backups copy the files folder and a restore only
# adds to it, so a restored backup still knows that the account is gone.
CLOSED_FOLDER = "closed-ebay-accounts"

logger = logging.getLogger(__name__)


class _Later(Exception):
    """This notice can't be judged in this round. It stays at the receiver."""


class _EbayKeys:
    """eBay's keys for one round, each asked for once. None is a key eBay doesn't know."""

    def __init__(self, ebay: EbayClient) -> None:
        self._ebay = ebay
        self._found: dict[str, NoticeKey | None] = {}

    def get(self, key_id: str) -> NoticeKey | None:
        if key_id not in self._found:
            if len(self._found) >= MOST_KEYS_PER_ROUND:
                raise _Later
            self._found[key_id] = self._ebay.notice_key(key_id)
        return self._found[key_id]


# Is it from eBay?


def _is_from_ebay(notice: Notice, keys: _EbayKeys) -> bool:
    """As eBay's own SDK does it: the header is base64 JSON with the key's id and an ECDSA signature. The SDK checks it
    against the message written out again without spaces, so that counts too if the message didn't come that way."""
    try:
        header = json.loads(base64.b64decode(notice.signature))
        key_id, signature = header["kid"], base64.b64decode(header["signature"])
        without_spaces = json.dumps(json.loads(notice.body), separators=(",", ":"), ensure_ascii=False)
    except (ValueError, KeyError, TypeError, RecursionError):  # RecursionError: thousands of brackets in each other
        return False
    if not isinstance(key_id, str) or not KEY_ID.fullmatch(key_id):
        return False
    key = keys.get(key_id)
    if key is None:
        return False
    public_key, algorithm = _public_key(key), ec.ECDSA(DIGESTS[key.digest]())
    for text in (notice.body, without_spaces):
        try:
            public_key.verify(signature, text.encode(errors="replace"), algorithm)
        except InvalidSignature:
            continue
        return True
    return False


def _public_key(key: NoticeKey) -> ec.EllipticCurvePublicKey:
    """eBay sends the key on one line, without the line breaks the format asks for."""
    pem = key.pem.replace("-----BEGIN PUBLIC KEY-----", "-----BEGIN PUBLIC KEY-----\n")
    pem = pem.replace("-----END PUBLIC KEY-----", "\n-----END PUBLIC KEY-----")
    try:
        public_key = serialization.load_pem_public_key(pem.encode())
    except ValueError:
        public_key = None
    # Not the notice's fault, so it must not be thrown away as a false one.
    if not isinstance(public_key, ec.EllipticCurvePublicKey) or key.digest not in DIGESTS:
        raise BookkeepingError("eBay signs its notices in a way CARDLOT doesn't know yet. CARDLOT needs an update.")
    return public_key


def _closed_user_id(notice: Notice) -> str:
    """Who closed their account, or "" for another kind of notice."""
    message = json.loads(notice.body)
    if message["metadata"]["topic"] != TOPIC:
        return ""
    return message["notification"]["data"]["userId"]


# Picking up


class HandedOver:
    """A receiver with one page in it. On a server with several businesses the front desk picks the notices up, once for
    everyone, and hands every business each page (#444)."""

    def __init__(self, page: list[Notice], problem: str = "") -> None:
        self._page, self._problem = page, problem
        self.done: list[int] = []

    def waiting(self, after: int) -> list[Notice]:
        if self._problem:
            raise BookkeepingError(self._problem)
        return [notice for notice in self._page if notice.id > after]

    def picked_up(self, ids: list[int]) -> None:
        self.done += ids


def pick_up(
    factory: sessionmaker[Session], ebay: EbayClient, receiver: NoticeReceiver | HandedOver, files_dir: Path | None
) -> None:
    """Everything that waits now. The receiver deletes a notice only after CARDLOT saved what it did about it, so one
    that is cut off halfway comes again, which does no harm."""
    with session_scope(factory) as session:
        _know_whose_account(session, ebay)
    keys = _EbayKeys(ebay)
    after, false_ones = 0, 0
    while page := receiver.waiting(after):
        after = page[-1].id
        done: list[int] = []
        closed: set[str] = set()
        for notice in page:
            try:
                if _is_from_ebay(notice, keys):
                    closed.add(_closed_user_id(notice))
                else:
                    false_ones += 1
            except _Later:
                continue
            done.append(notice.id)
        with session_scope(factory) as session:
            for user_id in closed - {""}:
                _forget_seller(session, user_id, files_dir)
        if done:
            receiver.picked_up(done)
    if false_ones:
        logger.warning("Threw away %s notices that eBay didn't sign.", false_ones)


def _know_whose_account(session: Session, ebay: EbayClient) -> None:
    """For a sign-in from before CARDLOT kept eBay's id. Without it a notice about our own account would look like one
    about a stranger, so then nothing is picked up."""
    connected = ebay_account.connection(session, ebay)
    if connected is None or connected.ebay_user_id:
        return
    try:
        token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_IDENTITY,))
        connected.ebay_user_id = ebay.signed_in_user(token)
    except EbayError as refused:
        raise BookkeepingError(
            f"CARDLOT doesn't know which eBay account is yours. Connect eBay again. {refused}"
        ) from refused


def keep_picking_up(
    factory: sessionmaker[Session],
    ebay: EbayClient,
    receiver: NoticeReceiver,
    files_dir: Path | None,
    stop: threading.Event,
) -> None:
    """Runs in its own thread until ``stop`` is set. One failed round must not end it. After a day of them, the bell
    rings (ebay_health)."""
    while not stop.is_set():
        try:
            look(factory, ebay, receiver, files_dir)
        except Exception:
            logger.exception("Saving how the pick-up of eBay's notices went failed; trying again in an hour.")
        stop.wait(PICK_UP_EVERY_SECONDS)


def look(
    factory: sessionmaker[Session], ebay: EbayClient, receiver: NoticeReceiver | HandedOver, files_dir: Path | None
) -> None:
    """One round, and how it went."""
    problem: Exception | None = None
    try:
        pick_up(factory, ebay, receiver, files_dir)
    except BookkeepingError as refused:  # an EbayError too
        problem = refused
    except Exception:
        logger.exception("Picking up eBay's notices failed.")
        problem = BookkeepingError("Something went wrong in CARDLOT itself.")
    with session_scope(factory) as session:
        if problem is None:
            ebay_health.notices_came(session)
        else:
            ebay_health.notices_failed(session, problem)
        session.flush()
        sabo_watches.look_at_ebay_watch(session)


# Deleting


def _forget_seller(session: Session, user_id: str, files_dir: Path | None) -> None:
    connections = list(session.scalars(select(EbayConnection).where(EbayConnection.ebay_user_id == user_id)))
    if not connections:
        return
    _remember_closed(user_id, files_dir)
    _delete(session, connections)
    notifications.ebay_account_closed(session)


def forget_again(session: Session, files_dir: Path | None) -> None:
    """At every start: a backup from before the account was closed may just have been put back."""
    returned = [
        connected
        for connected in session.scalars(select(EbayConnection).where(EbayConnection.ebay_user_id != ""))
        if _was_closed(connected, files_dir)
    ]
    if returned:
        _delete(session, returned)


def _delete(session: Session, connections: list[EbayConnection]) -> None:
    """The sign-in with its policies, and the numbers of its listings. A card eBay sold keeps its numbers until the
    payout is booked: that sale belongs in the books."""
    for connected in connections:
        session.delete(connected)
    for card in session.scalars(select(Card).where(Card.ebay_order_id == "")):
        card.ebay_item_id = card.ebay_offer_id = ""
        if card.status == CardStatus.LISTED:  # its listing went with the account
            card.status, card.listed_date = CardStatus.HOLD, None
    for row in session.scalars(select(StillLiveOnEbay)):
        row.ebay_item_id = row.ebay_offer_id = row.end_problem = row.end_code = ""
        row.end_failing_since, row.ended_at = None, row.ended_at or utcnow()
    session.execute(delete(EbaySkippedListing))
    session.execute(delete(EbayListing))
    ebay_health.forget(session)
    audit.log(session, None, "ebay.account_closed", "ebay")
    session.flush()


def _closed_file(user_id: str, files_dir: Path) -> Path:
    return files_dir / CLOSED_FOLDER / hashlib.sha256(user_id.encode()).hexdigest()


def _remember_closed(user_id: str, files_dir: Path | None) -> None:
    if files_dir is None:
        return
    path = _closed_file(user_id, files_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(datetime.now(UTC).isoformat(timespec="seconds"), encoding="utf-8")


def _was_closed(connected: EbayConnection, files_dir: Path | None) -> bool:
    """Closed after this sign-in. One made later means that eBay opened the account again."""
    if files_dir is None:
        return False
    path = _closed_file(connected.ebay_user_id, files_dir)
    if not path.exists():
        return False
    closed_at = datetime.fromisoformat(path.read_text(encoding="utf-8"))
    signed_in_at = connected.connected_at
    if signed_in_at.tzinfo is None:  # SQLite drops the offset
        signed_in_at = signed_in_at.replace(tzinfo=UTC)
    return signed_in_at <= closed_at
