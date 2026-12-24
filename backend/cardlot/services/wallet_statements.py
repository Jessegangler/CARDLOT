"""Bring a PayPal or Venmo statement into Reconcile (#145).

A payment comes in as two lines, what the buyer paid and the fee that was kept: the first matches the sale, the second
goes to the fee account. Both carry the transaction ID in their ``dedup_key``, so no import ever adds them twice.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import ImportRefused
from ..imports import paypal, venmo
from ..imports.wallet import LineRole, WalletRow, WalletStatement
from ..models import FeedLine, User
from ..money import dollars
from . import accounts as acct
from . import ledger
from .feeds import LIVE_FEED_KEY_PREFIX

READERS: dict[str, Callable[[str], WalletStatement]] = {acct.PAYPAL: paypal.parse, acct.VENMO: venmo.parse}
GROSS, FEE = "gross", "fee"
DESCRIPTION_MAX_LENGTH = FLAG_MAX_LENGTH = 255


@dataclass
class WalletImport:
    added: list[FeedLine]
    already_in: int
    left_out: Counter[str]

    def summary(self) -> str:
        parts = [f"{len(self.added)} statement lines added, {self.already_in} already imported."]
        flagged = sum(1 for line in self.added if line.flag)
        if flagged:
            parts.append(f"{flagged} flagged in Reconcile: look at {'it' if flagged == 1 else 'them'} first.")
        if self.left_out:
            reasons = ", ".join(f"{count} {reason}" for reason, count in sorted(self.left_out.items()))
            parts.append(f"Rows left out, no money moved: {reasons}.")
        return " ".join(parts)


def import_file(session: Session, user: User | None, text: str, file_name: str, account_name: str) -> WalletImport:
    ledger.require_writer(user, "import statements")
    account_id = acct.account_id(session, account_name)
    statement = READERS[account_name](text)
    _refuse_beside_live_feed(session, account_id, account_name, statement)
    known = dict(
        session.execute(
            select(FeedLine.dedup_key, FeedLine.amount_cents).where(FeedLine.account_id == account_id)
        ).all()
    )
    result = WalletImport(added=[], already_in=0, left_out=statement.left_out)
    # Newest first, as the bank's own files are: ``feeds._closing_line`` counts on it when balances can't tell.
    for row in reversed(statement.rows):
        if row.cancels and not _is_in(known, account_id, row.transaction_id, row.cancels):
            result.left_out["hold or its release"] += 1
            continue
        lines = list(_lines(account_id, account_name, row, file_name))
        if not lines:
            result.left_out["of $0.00"] += 1
        for line in lines:
            if line.dedup_key not in known:
                session.add(line)
                result.added.append(line)
            elif known[line.dedup_key] == line.amount_cents:
                result.already_in += 1
            else:
                raise ImportRefused(
                    f"Row {row.row_number}: {row.transaction_id} came in before as "
                    f"{dollars(known[line.dedup_key])}, and is {dollars(line.amount_cents)} in this file. "
                    "Nothing was imported."
                )
    session.flush()
    audit.log(session, user, "feed.import", "account", account_id, f"{len(result.added)} lines from {file_name}")
    return result


def _lines(account_id: int, account_name: str, row: WalletRow, file_name: str) -> Iterator[FeedLine]:
    """The row's payment, then its fee. The balance the file gives is the one after both."""
    parts = [
        (GROSS, row.gross_cents, row.role, row.description, row.fee_cents),
        (FEE, row.fee_cents, LineRole.FEE, f"{account_name} fee · {row.description}", 0),
    ]
    for part, amount_cents, role, description, still_to_come in parts:
        if amount_cents or (part == GROSS and row.is_foreign):
            yield FeedLine(
                account_id=account_id,
                line_date=row.date,
                description=description[:DESCRIPTION_MAX_LENGTH],
                amount_cents=amount_cents,
                balance_cents=None if row.balance_cents is None else row.balance_cents - still_to_come,
                dedup_key=line_key(account_id, row.transaction_id, part),
                file_name=file_name,
                role=role.value,
                flag=row.flag[:FLAG_MAX_LENGTH],
            )


def line_key(account_id: int, transaction_id: str, part: str) -> str:
    return f"{account_id}|transaction {transaction_id}|{part}"


def _is_in(known: dict[str, int], account_id: int, *transaction_ids: str) -> bool:
    return any(line_key(account_id, transaction_id, GROSS) in known for transaction_id in transaction_ids)


def _refuse_beside_live_feed(session: Session, account_id: int, account_name: str, statement: WalletStatement) -> None:
    """A live feed gives a payment as one amount without its fee, so nothing tells it is the same as a row here."""
    if not statement.rows:
        return
    first_day = min(row.date for row in statement.rows)
    live = select(FeedLine.id).where(
        FeedLine.account_id == account_id,
        FeedLine.line_date >= first_day,
        FeedLine.dedup_key.startswith(LIVE_FEED_KEY_PREFIX),
    )
    if session.scalars(live).first() is not None:
        raise ImportRefused(
            f"{account_name}'s live feed already brought in lines from {first_day:%b %d, %Y} on, and this file would "
            "add them again. Export the days before that. Nothing was imported."
        )
