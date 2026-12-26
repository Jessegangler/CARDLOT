"""The last page of wrapping up a card show (#273): what goes into the books, in plain words, and the one OK that books
all of it or nothing. Any of the three owners may say OK, because Jesse wants that check to be the only one."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Account, AccountKind, CardShow, JournalEntry, User
from ..permissions import Permission, require
from . import accounts as acct
from . import show_posting
from .card_shows import standing_buys, standing_sales
from .ledger import post_entry
from .show_changes import describe, time_of

# What the accounts are called for someone who isn't a bookkeeper. Any other goes by its own name.
PLAIN_NAMES = {
    acct.SALE_OF_GOODS: "Sales, without the tax",
    acct.SALES_TAX: "Sales tax we owe",
    acct.COST_OF_GOODS_SOLD: "What the cards that left had cost",
    acct.CARD_INVENTORY: "Cards in stock, at cost",
    acct.CASH_ON_HAND: "Cash box",
    acct.DUE_TO_MEMBER: "To pay back to a partner",
}
# The order the totals are read in: the money first.
KIND_ORDER = [AccountKind.ASSET, AccountKind.INCOME, AccountKind.LIABILITY, AccountKind.COST]
LAST = [acct.CARD_INVENTORY, acct.CLEARING]
GOES_UP_WITH_A_DEBIT = {AccountKind.ASSET, AccountKind.COST}


@dataclass(frozen=True)
class Part:
    """What one entry, or the whole show, adds to an account. Below zero it takes away."""

    label: str
    cents: int


@dataclass(frozen=True)
class BookedEntry:
    """``client_id`` is that of the sale, buy or trade. The cash count has none."""

    client_id: str
    what: str
    parts: list[Part]


@dataclass(frozen=True)
class Booking:
    entries: list[BookedEntry]
    totals: list[Part]
    booked: bool
    # Changes when anything above does, so an OK only counts for what the person saw.
    version: str


def booking(session: Session, show: CardShow) -> Booking:
    """All of the show's entries, before the OK and after it."""
    rows = sorted([*standing_sales(show), *standing_buys(show)], key=lambda row: (time_of(row), row.client_id))
    found = [(row.client_id, describe(row), row.entry) for row in rows if row.entry is not None]
    count = session.get(JournalEntry, show.entry_id) if show.entry_id else None
    if count is not None and count.reversed_by_entry_id is None:
        found.append(("", "The cash count", count))
    entries = [BookedEntry(client_id, what, _parts([entry])) for client_id, what, entry in found]
    seen = [[each.client_id, each.what, [[part.label, part.cents] for part in each.parts]] for each in entries]
    return Booking(
        entries=entries,
        totals=_parts(entry for _, _, entry in found),
        booked=show_posting.is_booked(session, show),
        version=hashlib.sha256(json.dumps(seen).encode()).hexdigest()[:16],
    )


def book(session: Session, user: User | None, show: CardShow, version: str) -> None:
    """The final OK. All of it or nothing: one entry that can't be booked stops every one."""
    require(user, "book card shows", Permission.KEEP_BOOKS)
    if show.closed_at is None:
        raise BookkeepingError("Finish the event first.")
    drafts = show_posting.waiting(session, show)
    if not drafts:
        return  # Someone else said OK already.
    if version != booking(session, show).version:
        raise BookkeepingError("Something in this event was changed since you opened this page. Look at it again.")
    for entry in drafts:
        post_entry(session, user, entry, at_show=True)
    audit.log(session, user, "card_show.book", "card_show", show.id, f"{show.name}, {len(drafts)} entries")
    session.flush()


def _parts(entries: Iterable[JournalEntry]) -> list[Part]:
    accounts: dict[int, Account] = {}
    cents: Counter[int] = Counter()
    for line in (line for entry in entries for line in entry.lines):
        accounts[line.account_id] = line.account
        change = line.debit_cents - line.credit_cents
        cents[line.account_id] += change if line.account.kind in GOES_UP_WITH_A_DEBIT else -change
    return [
        _part(account, cents[account.id])
        for account in sorted(accounts.values(), key=_reading_order)
        if cents[account.id]
    ]


def _part(account: Account, cents: int) -> Part:
    if account.books_as == acct.CLEARING:  # A debit: less was counted than there should have been.
        return Part(f"Cash {'short' if cents > 0 else 'over'}, to explain", abs(cents))
    return Part(PLAIN_NAMES.get(account.books_as, account.name), cents)


def _reading_order(account: Account) -> tuple[int, int, int]:
    kind = KIND_ORDER.index(account.kind) if account.kind in KIND_ORDER else len(KIND_ORDER)
    return LAST.index(account.books_as) + 1 if account.books_as in LAST else 0, kind, account.id
