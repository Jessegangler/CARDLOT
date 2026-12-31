"""Bring a statement of any bank, credit card or payment app into Reconcile (#432).

First a preview, which saves nothing: how the file is read, which lines are new, and what CARDLOT must ask. Then the
save, which finds the same lines or refuses. How the file was read is kept for the account's next one.

PayPal, Venmo and the business bank's own file keep the importers they have (services/uploads.py).
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, ImportRefused
from ..imports import bank_csv, venmo
from ..imports.any_sheet.files import MAX_SHEET_FILE_BYTES
from ..imports.any_statement import Choices, Layout, Statement, StatementLine, read_statement
from ..imports.common import decode
from ..imports.spreadsheet import is_xlsx
from ..models import Account, FeedLine, StatementLayout, User
from ..permissions import Permission, require
from . import accounts as acct
from . import feeds, uploads

LONGEST_DESCRIPTION = 255


@dataclass(frozen=True)
class Preview:
    account: Account
    statement: Statement
    new: list[StatementLine]
    already_in: list[StatementLine]
    # The same day and amount is in this account already, in other words. It may be the same line from another file.
    maybe_in: list[StatementLine]

    @property
    def seen(self) -> str:
        """Changes when anything about the lines does, so the save brings in what the person looked at."""
        parts = [self.account.id, self.new, self.already_in, self.maybe_in]
        return hashlib.sha256(repr(parts).encode()).hexdigest()


def has_own_importer(session: Session, data: bytes, account_id: int) -> bool:
    """Whether /uploads reads this file for this account, as it always has. Refuses a file that is something else."""
    account = _money_account(session, account_id)
    if account.name in (acct.PAYPAL, acct.VENMO):
        return True
    try:
        kind = uploads.detect_kind(data)
    except ImportRefused:
        if not is_xlsx(data):
            venmo.refuse_personal(decode(data))
        return False
    if kind != "bank_statement":
        raise ImportRefused(
            f"This is {uploads.KIND_NAMES[kind]}, not a statement of {account.name}. Nothing was imported."
        )
    return account.id == acct.find_account_id(session, acct.BUSINESS_BANK)


def preview(
    session: Session, user: User | None, data: bytes, file_name: str, account_id: int, choices: Choices
) -> Preview:
    require(user, "import statements", Permission.KEEP_BOOKS)
    account = _money_account(session, account_id)
    if len(data) > MAX_SHEET_FILE_BYTES:
        raise ImportRefused(f"{file_name} is too large. Nothing was imported.")
    if has_own_importer(session, data, account_id):
        raise ImportRefused(
            f"{file_name} is one CARDLOT knows already, so it needs no preview. Nothing was imported yet: import "
            "it as it is."
        )
    saved = session.get(StatementLayout, account_id)
    last_time = Layout(saved.columns, saved.day_first, saved.plus_is_out) if saved else None
    statement = read_statement(
        data, file_name, is_credit_card=account.is_credit_card, choices=choices, last_time=last_time
    )
    if not is_xlsx(data) and bank_csv.looks_like(decode(data)):
        bank = acct.business_bank_name(session)
        statement.warnings.append(
            f"{bank}'s own statements look just like this. Check that it is one of {account.name}."
        )
    return _compare(session, account, statement)


def save(
    session: Session,
    user: User | None,
    data: bytes,
    file_name: str,
    account_id: int,
    choices: Choices,
    *,
    seen: str,
    bring_in_doubts: bool,
    files_dir: Path | None,
) -> feeds.FeedImportResult:
    """``seen`` comes from the preview. ``bring_in_doubts``: the lines that may be in already are other ones."""
    found = preview(session, user, data, file_name, account_id, choices)
    if not found.statement.is_clear:
        raise BookkeepingError("CARDLOT can't read this file yet. Answer the questions about it first.")
    if found.seen != seen:
        raise BookkeepingError("Something changed since you looked at this file. Look at it once more, then import it.")
    stored_name = uploads.stored_name_for(file_name)
    keys = _keys(account_id, found.statement.lines)
    coming_in = {line.row for line in [*found.new, *(found.maybe_in if bring_in_doubts else [])]}
    added = []
    for line, key in zip(found.statement.lines, keys, strict=True):
        if line.row not in coming_in:
            continue
        from_bank = feeds.unclaimed_twin(session, account_id, line.line_date, line.amount_cents, from_live_feed=True)
        if from_bank is not None:
            from_bank.dedup_key = key  # so the same file, imported again, knows this line
            continue
        feed_line = FeedLine(
            account_id=account_id,
            line_date=line.line_date,
            description=_words(line),
            amount_cents=line.amount_cents,
            balance_cents=line.balance_cents,
            dedup_key=key,
            file_name=stored_name,
        )
        session.add(feed_line)
        added.append(feed_line)
    _remember(session, account_id, found.statement.layout)
    session.flush()
    audit.log(session, user, "feed.import", "account", account_id, f"{len(added)} lines from {stored_name}")
    feeds.auto_reconcile_payouts(session, user)
    uploads.keep_copy(data, stored_name, files_dir)
    return feeds.FeedImportResult(added, len(keys) - len(added))


def _money_account(session: Session, account_id: int) -> Account:
    account = session.get(Account, account_id)
    if account is None or not account.is_money_account or not account.active:
        raise BookkeepingError("Pick the bank account, credit card or payment app this statement is for.")
    return account


def _compare(session: Session, account: Account, statement: Statement) -> Preview:
    """Which lines are in already. The bank's words make a line known; its day and amount alone make a doubt."""
    keys = _keys(account.id, statement.lines)
    in_books = session.execute(
        select(FeedLine.dedup_key, FeedLine.line_date, FeedLine.amount_cents).where(FeedLine.account_id == account.id)
    ).all()
    known = {row.dedup_key for row in in_books}
    # A line the live feed brought in is found again by ``unclaimed_twin``.
    others = Counter(
        (row.line_date, row.amount_cents)
        for row in in_books
        if row.dedup_key not in set(keys) and not row.dedup_key.startswith(feeds.LIVE_FEED_KEY_PREFIX)
    )
    found = Preview(account, statement, [], [], [])
    turned_around = 0
    left = others.copy()
    for line, key in zip(statement.lines, keys, strict=True):
        same = (line.line_date, line.amount_cents)
        if key in known:
            found.already_in.append(line)
        elif left[same] > 0:
            left[same] -= 1
            found.maybe_in.append(line)
        else:
            found.new.append(line)
            turned_around += others[line.line_date, -line.amount_cents] > 0
    if turned_around > 1 and turned_around == len(found.new):
        raise ImportRefused(
            "Every line of this file is in already with plus and minus the other way round. Nothing was imported. "
            "Check whether a plus is money out on this statement."
        )
    return found


def _keys(account_id: int, lines: Sequence[StatementLine]) -> list[str]:
    """What each line is known by, so no file adds it twice. Two equal purchases on one day are numbered, from the
    oldest: a longer file, exported later, gives them the same numbers."""
    times: Counter[str] = Counter()
    keys = []
    for line in reversed(lines):
        if line.transaction_id:
            what = f"id {line.transaction_id}"
        else:
            what = " ".join(line.description.split()).upper()[:LONGEST_DESCRIPTION]
        key = f"{account_id}|{line.line_date.isoformat()}|{what}|{line.amount_cents}"
        if line.check_number:
            key += f"|check {line.check_number}"
        times[key] += 1
        keys.append(f"{key}|any" if times[key] == 1 else f"{key}|any {times[key]}")
    return keys[::-1]


def _words(line: StatementLine) -> str:
    check = line.check_number
    words = (
        line.description if not check or check in line.description.split() else f"{line.description} (check {check})"
    )
    return words[:LONGEST_DESCRIPTION]


def _remember(session: Session, account_id: int, layout: Layout | None) -> None:
    if layout is None:
        return
    saved = session.get(StatementLayout, account_id) or StatementLayout(account_id=account_id)
    saved.columns, saved.day_first, saved.plus_is_out = layout.columns, layout.day_first, layout.plus_is_out
    session.add(saved)
