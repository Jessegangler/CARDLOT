"""Live bank connections through Plaid (B7 A): new bank lines arrive by themselves, next to the CSV import.

One connection feeds one money account. The lines it brings are ordinary feed lines, so suggestions, Reconcile
and the Tasks card treat them exactly like lines from a statement file. Only settled transactions come in: a
pending one can still change its amount or disappear.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, object_session

from .. import audit
from ..errors import BookkeepingError
from ..models import Account, BankConnection, FeedLine, FeedLineStatus, User, as_utc, utcnow
from ..money import to_cents
from ..permissions import Permission, require
from ..plaid import (
    CHANGED_WHILE_READING,
    CONNECTION_FAILED,
    SANDBOX,
    SIGN_IN_REQUIRED,
    LinkPage,
    PlaidClient,
    PlaidError,
)
from ..sign_in_keys import KeyFileProblem, keys_of
from . import business, feeds, notifications, token_cipher
from .known_names import DELETED_NAME

TOKEN_KEY_PURPOSE = b"cardlot bank access token|"
DESCRIPTION_MAX_LENGTH = 255
MAX_READ_ATTEMPTS = 3
BAD_FIELD = "INVALID_FIELD"
UNREADABLE_TOKEN = "UNREADABLE_TOKEN"
KEY_FILE_PROBLEM = "KEY_FILE_PROBLEM"
ACCOUNT_NOT_SHARED = "ACCOUNT_NOT_SHARED"
# Errors that signing in at the bank again puts right.
SIGN_IN_AGAIN_CODES = (SIGN_IN_REQUIRED, ACCOUNT_NOT_SHARED)
# Reasons CARDLOT finds itself for a feed that brings nothing in.
BANK_NOT_READ = "BANK_NOT_READ"
CHECK_CRASHED = "CHECK_CRASHED"
NOT_CHECKED = "NOT_CHECKED"
ACCOUNT_NOT_CHOSEN = "ACCOUNT_NOT_CHOSEN"

# Plaid reads the bank at least once a day, so a day and a half without a reading means something is wrong.
LONGEST_NORMAL_SILENCE = timedelta(hours=36)
# A stopped feed is brought up again every day until it works, so one missed notification can't hide it.
WARN_AGAIN_AFTER = timedelta(days=1)

logger = logging.getLogger(__name__)

# The background check and a click on "Check now" must not import the same transactions at the same moment.
_one_at_a_time = threading.RLock()


@dataclass(frozen=True)
class Changes:
    """Everything that changed at the bank since the last check."""

    added: list[dict[str, Any]]
    modified: list[dict[str, Any]]
    removed_ids: list[str]
    cursor: str


def connection_for(session: Session, account_id: int) -> BankConnection | None:
    return session.scalars(select(BankConnection).where(BankConnection.account_id == account_id)).first()


def default_start_date(session: Session, account_id: int) -> date:
    """The last statement line's day (more can have landed later that day; ones already in are recognised), or the
    first of this month."""
    latest = session.scalar(select(func.max(FeedLine.line_date)).where(FeedLine.account_id == account_id))
    return latest or business.today(session).replace(day=1)


def start_link(
    session: Session, plaid: PlaidClient, user: User, account_id: int, start_date: date | None = None
) -> LinkPage:
    """The bank sign-in page for an account: a first connection, or signing in again on the one it has."""
    require(user, "connect bank accounts", Permission.CONNECT)
    account = session.get(Account, account_id)
    if account is None or not account.is_bank:
        raise BookkeepingError("Pick one of the bank accounts in the chart of accounts.")
    keys_of(session).newest()  # a problem with the key must show before the bank is connected, not after
    connection = connection_for(session, account_id)
    token = _access_token(plaid, connection) if connection else None
    return plaid.create_link_page(user.id, token, start_date or default_start_date(session, account_id))


def finish_link(
    session: Session,
    plaid: PlaidClient,
    user: User,
    account_id: int,
    link_token: str,
    start_date: date | None = None,
) -> BankConnection | None:
    """Save the connection once Jesse is done on the bank's page. None means they are still on it.

    Commits as soon as the bank's token is saved: a token lost to a later error would leave a connection at Plaid
    that CARDLOT can neither use nor remove, and the free plan allows only ten."""
    require(user, "connect bank accounts", Permission.CONNECT)
    with _one_at_a_time:
        sessions = plaid.link_sessions(link_token)
        finished = bool(sessions) and all(link.get("finished_at") for link in sessions)
        connection = connection_for(session, account_id)
        if connection is None:
            signed_in = _signed_in_bank(sessions)
            if signed_in is None:
                if finished:
                    raise BookkeepingError("The bank sign-in was closed before it finished. Nothing was connected.")
                return None
            keys_of(session).newest()  # again: the token below can be fetched only once
            connection = BankConnection(
                account_id=account_id,
                environment=plaid.environment,
                institution_name=(signed_in.get("institution") or {}).get("name") or "Bank",
                access_token_encrypted=token_cipher.lock_sign_in(
                    keys_of(session), TOKEN_KEY_PURPOSE, plaid.exchange_public_token(signed_in["public_token"])
                ),
                start_date=start_date or default_start_date(session, account_id),
                created_by_id=user.id,
            )
            session.add(connection)
            session.flush()
            audit.log(session, user, "bank.connect", "account", account_id, connection.institution_name)
            session.commit()
        elif not finished:
            return None
        sync(session, plaid, connection)
    return connection


def bank_accounts_shared(plaid: PlaidClient, connection: BankConnection) -> list[dict[str, Any]]:
    """The accounts at the bank that Jesse allowed this connection to see."""
    return plaid.accounts(_access_token(plaid, connection))


def choose_bank_account(
    session: Session, plaid: PlaidClient, user: User, connection: BankConnection, plaid_account_id: str
) -> None:
    """Say which account at the bank feeds this one, when several were shared and none could be told apart."""
    require(user, "connect bank accounts", Permission.CONNECT)
    if connection.plaid_account_id:
        raise BookkeepingError("This connection already has its bank account.")
    if plaid_account_id not in {shared["account_id"] for shared in bank_accounts_shared(plaid, connection)}:
        raise BookkeepingError("The bank did not share that account.")
    connection.plaid_account_id = plaid_account_id
    audit.log(session, user, "bank.choose_account", "account", connection.account_id)
    sync(session, plaid, connection)


def disconnect(session: Session, plaid: PlaidClient, user: User, connection: BankConnection) -> None:
    """Stop the feed and end CARDLOT's access at Plaid. Lines already brought in stay."""
    require(user, "disconnect bank accounts", Permission.CONNECT)
    _end(session, plaid, user, connection)


def end_all(session: Session, plaid: PlaidClient | None) -> int:
    """The business leaves CARDLOT. Each one is saved as it goes, so a later one that fails can be tried again alone."""
    connections = session.scalars(select(BankConnection)).all()
    if connections and plaid is None:
        raise BookkeepingError(
            "CARDLOT can't reach the banks now, so they can't be disconnected. Ask whoever runs this CARDLOT."
        )
    for connection in connections:
        _end(session, plaid, None, connection)
        session.commit()
    return len(connections)


def _end(session: Session, plaid: PlaidClient, user: User | None, connection: BankConnection) -> None:
    with _one_at_a_time:
        try:
            plaid.remove_item(_access_token(plaid, connection))
        except PlaidError as error:
            if error.code not in (UNREADABLE_TOKEN, "ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"):
                raise
            if error.code == UNREADABLE_TOKEN:
                # Plaid goes on asking money for it until a person removes it there.
                logger.warning("The connection to %s is still at Plaid: remove it there.", connection.institution_name)
        audit.log(session, user, "bank.disconnect", "account", connection.account_id, connection.institution_name)
        session.delete(connection)
        session.flush()


def check_all(session: Session, plaid: PlaidClient | None) -> None:
    """The background check: bring in what is new, and warn about every feed that has stopped, whatever the reason.

    A bank that wants a new sign-in is not asked again until Jesse signs in. Plaid's pretend banks are left alone when
    the app runs on the real ones."""
    for connection in session.scalars(select(BankConnection)).all():
        if plaid is None or connection.environment != plaid.environment:
            if connection.environment == SANDBOX:
                continue
            connection.error_code = NOT_CHECKED
            connection.error_message = (
                "CARDLOT can't reach this bank. Whoever runs this CARDLOT needs to look under Settings › Connections."
            )
        elif connection.error_code not in SIGN_IN_AGAIN_CODES:
            _sync_safely(session, plaid, connection)
        _warn_if_stopped(session, connection)
        session.commit()


def _sync_safely(session: Session, plaid: PlaidClient, connection: BankConnection) -> None:
    """An answer CARDLOT can't handle must not stop the other banks' checks, or go unnoticed."""
    try:
        sync(session, plaid, connection)
    except Exception:
        logger.exception("Checking bank connection %s failed.", connection.id)
        session.rollback()
        connection.error_code = CHECK_CRASHED
        connection.error_message = "CARDLOT could not handle the bank's answer. The server window shows the details."


def _warn_if_stopped(session: Session, connection: BankConnection) -> None:
    """Notify at once, again when the reason changes, and every day until the feed works."""
    code = connection.error_code
    if not code and not connection.plaid_account_id:
        code = ACCOUNT_NOT_CHOSEN
    if not code:
        connection.warned_at, connection.warned_code = None, ""
        return
    now = utcnow()
    last_worked = as_utc(connection.last_synced_at or connection.created_at)
    if code == CONNECTION_FAILED and now - last_worked < LONGEST_NORMAL_SILENCE:
        return  # the internet was out for a moment
    if (
        connection.warned_at is not None
        and connection.warned_code == code
        and now - as_utc(connection.warned_at) < WARN_AGAIN_AFTER
    ):
        return
    connection.warned_at, connection.warned_code = now, code
    bank = connection.institution_name
    if code in SIGN_IN_AGAIN_CODES:
        title, what_to_do = f"{bank} needs you to sign in again", "Open Bank accounts and click Sign in again."
    elif code == ACCOUNT_NOT_CHOSEN:
        title, what_to_do = f"Choose the account at {bank}", "Open Bank accounts and pick which account this is."
    else:
        title, what_to_do = f"The live feed from {bank} has stopped", connection.error_message
    notifications.bank_feed_stopped(session, connection, title, what_to_do)


def sync(session: Session, plaid: PlaidClient, connection: BankConnection) -> list[FeedLine]:
    """Bring in what is new at the bank. A failure is kept on the connection for the screen to show."""
    with _one_at_a_time:
        session.flush()
        session.refresh(connection)  # the background check may have moved the cursor since this was loaded
        try:
            token = _access_token(plaid, connection)
            shared = plaid.accounts(token)
            bank_account = _bank_account(connection, shared)
            if bank_account is None:
                if connection.plaid_account_id:
                    raise PlaidError(ACCOUNT_NOT_SHARED, "The bank no longer shares this account. Sign in again.")
                return []
            changes = _read_changes(plaid, token, connection.cursor)
            bank_read_at = plaid.bank_last_read_at(token)
        except PlaidError as error:
            connection.error_code, connection.error_message = error.code, str(error)
            _warn_if_stopped(session, connection)
            return []
        connection.plaid_account_id = bank_account["account_id"]
        connection.bank_account_mask = bank_account.get("mask") or ""
        added = _apply(session, connection, changes)
        connection.cursor = changes.cursor
        connection.error_code = connection.error_message = ""
        connection.last_synced_at = utcnow()
        _save_balance(session, connection, bank_account)
        _note_bank_not_read(connection, bank_read_at)
        _warn_if_stopped(session, connection)
        session.flush()
        if added:
            audit.log(session, None, "feed.live", "account", connection.account_id, f"{len(added)} lines from the bank")
            notifications.new_bank_lines(session, connection, added)
            feeds.auto_reconcile_payouts(session, None)
        return added


def _note_bank_not_read(connection: BankConnection, bank_read_at: datetime | None) -> None:
    """Plaid answers normally, with nothing new, even while it can't reach the bank. Only its last reading tells."""
    last_read = as_utc(bank_read_at or connection.created_at)
    if utcnow() - last_read > LONGEST_NORMAL_SILENCE:
        connection.error_code = BANK_NOT_READ
        connection.error_message = (
            f"Plaid has not been able to read the bank since {last_read:%b %d}. Compare with the bank's own website; "
            "a statement file brings in what is missing."
        )


def _signed_in_bank(sessions: list[dict[str, Any]]) -> dict[str, Any] | None:
    for link in sessions:
        for result in (link.get("results") or {}).get("item_add_results") or []:
            return result
    return None


def _bank_account(connection: BankConnection, shared: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The account at the bank that feeds this one: the one chosen before, the only one, or the one with the same
    last digits. None when Jesse has to choose."""
    if connection.plaid_account_id:
        return next((bank for bank in shared if bank["account_id"] == connection.plaid_account_id), None)
    if len(shared) == 1:
        return shared[0]
    number = connection.account.bank_account_number.strip()
    same_digits = [bank for bank in shared if bank.get("mask") and number.endswith(bank["mask"])]
    return same_digits[0] if len(same_digits) == 1 else None


def _read_changes(plaid: PlaidClient, token: str, start_cursor: str) -> Changes:
    """Every page since the last check. Plaid asks to start over when the data changes between two pages."""
    for attempt in range(1, MAX_READ_ATTEMPTS + 1):
        try:
            return _read_pages(plaid, token, start_cursor)
        except PlaidError as error:
            if start_cursor and _refuses_the_cursor(error):
                start_cursor = ""  # everything again; each line's bank id keeps it from coming in twice
                continue
            if error.code != CHANGED_WHILE_READING or attempt == MAX_READ_ATTEMPTS:
                raise
    raise AssertionError("unreachable")


def _refuses_the_cursor(error: PlaidError) -> bool:
    """A bookmark Plaid no longer takes, as after restoring an old backup (#263). Plaid's docs name no code of its own
    for it, so only a refused field that is the cursor counts. Any other refusal must not start over: Plaid warns that
    a long history may then not load at all."""
    return error.code == BAD_FIELD and "cursor" in str(error).lower()


def _read_pages(plaid: PlaidClient, token: str, cursor: str) -> Changes:
    added: list[dict[str, Any]] = []
    modified: list[dict[str, Any]] = []
    removed_ids: list[str] = []
    while True:
        page = plaid.transactions_page(token, cursor)
        added += page["added"]
        modified += page["modified"]
        removed_ids += [removed["transaction_id"] for removed in page["removed"]]
        cursor = page["next_cursor"]
        if not page["has_more"]:
            return Changes(added, modified, removed_ids, cursor)


def _apply(session: Session, connection: BankConnection, changes: Changes) -> list[FeedLine]:
    for transaction_id in changes.removed_ids:
        _remove(session, transaction_id)
    new_lines = []
    ours = [t for t in changes.added + changes.modified if t["account_id"] == connection.plaid_account_id]
    for transaction in sorted(ours, key=lambda t: t["date"]):
        if transaction["pending"]:
            continue
        line = _line_with_id(session, transaction["transaction_id"])
        if line is not None:
            _update(session, line, transaction)
        elif date.fromisoformat(transaction["date"]) >= connection.start_date:
            new_line = _add(session, connection.account_id, transaction)
            if new_line is not None:
                new_lines.append(new_line)
    return new_lines


def _add(session: Session, account_id: int, transaction: dict[str, Any]) -> FeedLine | None:
    """A new line, or None when a statement file already brought this transaction in."""
    transaction_id = transaction["transaction_id"]
    line_date, amount_cents = date.fromisoformat(transaction["date"]), _amount_cents(transaction)
    already_imported = feeds.unclaimed_twin(session, account_id, line_date, amount_cents, from_live_feed=False)
    if already_imported is not None:
        already_imported.external_id = transaction_id
        return None
    line = FeedLine(
        account_id=account_id,
        line_date=line_date,
        description=_description(transaction),
        amount_cents=amount_cents,
        dedup_key=f"{feeds.LIVE_FEED_KEY_PREFIX}{transaction_id}",
        external_id=transaction_id,
    )
    session.add(line)
    session.flush()
    return line


def _update(session: Session, line: FeedLine, transaction: dict[str, Any]) -> None:
    """The bank corrected a line. One already reconciled is in the books, so it is only noted in the audit log."""
    if line.status != FeedLineStatus.UNMATCHED:
        if line.amount_cents != _amount_cents(transaction):
            detail = f"the bank now says {_amount_cents(transaction)} cents; the books have {line.amount_cents}"
            audit.log(session, None, "feed.changed_after_reconcile", "feed_line", line.id, detail)
        return
    line.line_date = date.fromisoformat(transaction["date"])
    line.amount_cents = _amount_cents(transaction)
    if DELETED_NAME not in line.description:  # or the bank would bring a deleted person back
        line.description = _description(transaction)


def _remove(session: Session, transaction_id: str) -> None:
    line = _line_with_id(session, transaction_id)
    if line is None:
        return
    if line.status != FeedLineStatus.UNMATCHED:
        audit.log(session, None, "feed.removed_after_reconcile", "feed_line", line.id, "the bank took this line back")
    elif line.dedup_key.startswith(feeds.LIVE_FEED_KEY_PREFIX):
        audit.log(session, None, "feed.removed", "feed_line", line.id, line.description)
        session.delete(line)
        session.flush()
    else:
        line.external_id = None  # a statement file has it too, so it stays


def _line_with_id(session: Session, transaction_id: str) -> FeedLine | None:
    return session.scalars(select(FeedLine).where(FeedLine.external_id == transaction_id)).first()


def _amount_cents(transaction: dict[str, Any]) -> int:
    """Plaid counts money leaving the account as positive; CARDLOT, like the bank, as negative."""
    return -to_cents(float(transaction["amount"]))


def _description(transaction: dict[str, Any]) -> str:
    return (transaction.get("original_description") or transaction["name"])[:DESCRIPTION_MAX_LENGTH]


def _save_balance(session: Session, connection: BankConnection, bank_account: dict[str, Any]) -> None:
    current = bank_account["balances"].get("current")
    if current is not None:
        connection.balance_cents = to_cents(float(current))
        connection.balance_date = business.today(session)


def lock_with_newest_key(session: Session, plaid: PlaidClient) -> None:
    """At every start: moves over sign-ins from before CARDLOT had its own key, or from before the newest one."""
    for connection in session.scalars(select(BankConnection)):
        connection.access_token_encrypted = token_cipher.lock_again(
            keys_of(session), TOKEN_KEY_PURPOSE, plaid.secret, connection.access_token_encrypted
        )


def _access_token(plaid: PlaidClient, connection: BankConnection) -> str:
    if connection.environment != plaid.environment:
        raise BookkeepingError(
            f"This bank was connected in Plaid's {connection.environment} mode, and CARDLOT now uses its "
            f"{plaid.environment} mode. Nothing was changed. Ask whoever runs this CARDLOT to switch it back."
        )
    try:
        return token_cipher.open_sign_in(
            keys_of(object_session(connection)), TOKEN_KEY_PURPOSE, plaid.secret, connection.access_token_encrypted
        )
    except token_cipher.InvalidToken as error:
        raise PlaidError(
            UNREADABLE_TOKEN,
            "CARDLOT can't open the saved sign-in to this bank, for example because it was moved to another computer. "
            "Disconnect the bank and connect it again.",
        ) from error
    except KeyFileProblem as error:
        raise PlaidError(KEY_FILE_PROBLEM, str(error)) from error
