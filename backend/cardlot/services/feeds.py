"""Bank feeds: import statement lines, suggest matches, confirm them, and reconcile (flowchart B7).

A feed line is never booked twice: it is either matched to entries already recorded, or Jesse turns it into a
new entry. A payment logged at a card show that waits for its final OK is neither yet: that show comes first (#273).
Every match marks the entries Reconciled (B0 entry status).
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..imports import bank_csv
from ..imports.wallet import LineRole
from ..models import (
    HISTORY_SOURCES,
    Account,
    BankConnection,
    CardShow,
    Contact,
    EntrySource,
    EntryStatus,
    FeedLine,
    FeedLineStatus,
    FeedMatch,
    JournalEntry,
    JournalLine,
    MatchRule,
    Payout,
    PayoutStatus,
    User,
    as_utc,
)
from ..money import dollars
from ..permissions import Permission, require
from . import accounts as acct
from . import renewal_costs, show_posting, wallet_matching
from .booking import book
from .ledger import LineInput

SAME_AMOUNT_WINDOW = timedelta(days=3)
# Reconcile's "Find & Match": entries this close to the line's date are offered, nearest amount first.
FIND_AND_MATCH_WINDOW = timedelta(days=60)
FIND_AND_MATCH_LIMIT = 50
# dedup_key of a line only the live bank feed has brought in; a statement file's keys start with the account id.
LIVE_FEED_KEY_PREFIX = "plaid|"
BOOKED_STATUSES = (EntryStatus.POSTED, EntryStatus.RECONCILED, EntryStatus.LOCKED)


@dataclass
class FeedImportResult:
    added: list[FeedLine]
    skipped_duplicates: int


@dataclass(frozen=True)
class Suggestion:
    """B7 B: what the app thinks a line is. ``kind`` is payout, entry, show, draft, payout_draft,
    transfer, fee, renewal or rule."""

    kind: str
    label: str
    entry_ids: tuple[int, ...] = ()
    rule_id: int | None = None
    account_id: int | None = None
    show_id: int | None = None
    document_id: int | None = None  # kind "renewal": the paper it pays for; ``account_id`` None: not picked yet


def import_bank_file(
    session: Session, user: User | None, data: bytes | str, file_name: str = "", account_name: str = acct.BUSINESS_BANK
) -> FeedImportResult:
    """B7 A: lines already imported (same account, date, description, amount, balance, check number) are skipped."""
    require(user, "import bank files", Permission.KEEP_BOOKS)
    account_id = acct.account_id(session, account_name)
    rows = bank_csv.parse(data)
    known = set(session.scalars(select(FeedLine.dedup_key).where(FeedLine.account_id == account_id)))
    keys = {row.dedup_key(account_id) for row in rows if not row.check_number}
    without_number = known - keys - {key_without_words(key) for key in keys}
    added = []
    for row in rows:
        key = row.dedup_key(account_id)
        if _known_as(key, known):
            continue
        known.add(key)
        old_key = _known_as(row.key_without_check(account_id), without_number)
        if row.check_number and old_key:
            without_number.remove(old_key)
            _add_check_number(session, old_key, row)
            continue
        from_bank = unclaimed_twin(session, account_id, row.date, row.amount, from_live_feed=True)
        if from_bank is not None:
            from_bank.dedup_key = key  # so the same file, imported again, knows this line
            continue
        line = FeedLine(
            account_id=account_id,
            line_date=row.date,
            description=row.words(),
            amount_cents=row.amount,
            balance_cents=row.balance,
            dedup_key=key,
            file_name=file_name,
        )
        session.add(line)
        added.append(line)
    session.flush()
    audit.log(session, user, "feed.import", "account", account_id, f"{len(added)} lines from {file_name}")
    auto_reconcile_payouts(session, user)
    return FeedImportResult(added=added, skipped_duplicates=len(rows) - len(added))


def _add_check_number(session: Session, old_key: str, row: bank_csv.BankRow) -> None:
    """A check imported before its number was read (#373). It stands for one check only, so the other checks that were
    taken for the same one can still come in from the same file."""
    line = session.scalars(select(FeedLine).where(FeedLine.dedup_key == old_key)).one()
    new_key = row.dedup_key(line.account_id)
    if old_key != row.key_without_check(line.account_id):  # its words hold a name that was deleted
        line.dedup_key = key_without_words(new_key)
        return
    line.dedup_key = new_key
    line.description = row.words()


def key_without_words(key: str) -> str:
    """The key of a line whose words held the name of a person we deleted (services/person_data.py). It can't be read,
    but the same statement, imported again, still knows the line."""
    account_id = key.partition("|")[0]
    return f"{account_id}|deleted {hashlib.sha256(key.encode()).hexdigest()}"


def _known_as(key: str, known: set[str]) -> str:
    """How ``known`` has this key: as it is, or without its words. "" when it isn't there."""
    return next((each for each in (key, key_without_words(key)) if each in known), "")


def unclaimed_twin(
    session: Session, account_id: int, line_date: date, amount_cents: int, *, from_live_feed: bool
) -> FeedLine | None:
    """The same transaction brought in the other way: by the live feed, or by a statement file.

    The two word and date a transaction differently, so the same amount within 3 days counts, nearest date first.
    Each line stands in for one transaction only, so two equal purchases stay two lines."""
    if from_live_feed:
        only_seen_one_way = FeedLine.dedup_key.startswith(LIVE_FEED_KEY_PREFIX)
    else:
        only_seen_one_way = FeedLine.external_id.is_(None)
    twins = session.scalars(
        select(FeedLine).where(
            FeedLine.account_id == account_id,
            FeedLine.amount_cents == amount_cents,
            FeedLine.line_date.between(line_date - SAME_AMOUNT_WINDOW, line_date + SAME_AMOUNT_WINDOW),
            only_seen_one_way,
        )
    ).all()
    return min(twins, key=lambda twin: (abs((twin.line_date - line_date).days), twin.id), default=None)


def suggest(session: Session, line: FeedLine, user: User | None = None) -> Suggestion | None:
    """B7 B, in this order: 1. a payout ID in the text; 2. a booked entry with the same amount within 3 days;
    3. a payment at a card show that isn't in the books yet; 4. a draft for the same amount, which has to be posted
    first, or the line would be booked twice; 5. a transfer or a fee, when a PayPal or Venmo statement says so (#145);
    6. what a renewed paper cost (#234), if the ``user`` may see that paper; 7. a saved rule."""
    payout = _payout_named_in(session, line)
    if payout is not None and payout.entry_id is not None:
        return Suggestion("payout", f"eBay Payout {payout.payout_ref}", entry_ids=(payout.entry_id,))
    typed_fee = wallet_matching.sale_fee_entry(session, line)
    entries = _same_amount_entries(session, line) or ([typed_fee] if _confirms(session, typed_fee, line) else [])
    if entries:
        others = len(entries) - 1
        also = f" ({others} {'other fits' if others == 1 else 'others fit'} too: check Find & Match)" if others else ""
        return Suggestion("entry", entries[0].reference + also, entry_ids=(entries[0].id,))
    show = _show_to_wrap_up(session, line)
    if show is not None:
        return Suggestion("show", show.name, show_id=show.id)
    draft = _waiting_draft(session, line)
    if draft is not None:
        is_payout = session.scalar(select(Payout.id).where(Payout.entry_id == draft.id)) is not None
        return Suggestion("payout_draft" if is_payout else "draft", draft.reference)
    transfer = _account_suggested(session, wallet_matching.transfer_account_id(session, line))
    if transfer is not None:
        towards = "to" if line.amount_cents < 0 else "from"
        return Suggestion("transfer", f"Transfer {towards} {transfer.name}", account_id=transfer.id)
    if line.role == LineRole.FEE:
        fee_account = _account_suggested(session, wallet_matching.fee_account_id(session, line))
        if fee_account is not None:
            return Suggestion("fee", f"{fee_account.code} {fee_account.name}", account_id=fee_account.id)
    paper = renewal_costs.paper_paid_by(session, line, user)
    if paper is not None:
        words = renewal_costs.in_words(paper)
        return Suggestion("renewal", words, account_id=paper.cost_account_id, document_id=paper.id)
    rule = _matching_rule(session, line)
    if rule is not None:
        code = rule.account.code or rule.account.name
        return Suggestion(
            "rule", f"{code} {rule.account.name}: {rule.description}", rule_id=rule.id, account_id=rule.account_id
        )
    return None


def _account_suggested(session: Session, account_id: int | None) -> Account | None:
    return None if account_id is None else session.get(Account, account_id)


def match_line(session: Session, user: User | None, line: FeedLine, entry_ids: list[int]) -> FeedLine:
    """Confirm a line against one or more booked entries. Their amounts on this account must add up to the line."""
    require(user, "reconcile", Permission.POST)
    _require_unmatched(line)
    if not entry_ids:
        raise BookkeepingError("Pick at least one entry.")
    entries = [session.get(JournalEntry, entry_id) for entry_id in entry_ids]
    if any(entry is None for entry in entries):
        raise BookkeepingError(
            "One of these entries isn't in the books any more. Nothing was changed. Load this page again."
        )
    for entry in entries:
        if not _is_matchable(session, entry, line.account_id):
            raise BookkeepingError(
                f"'{entry.reference}' can't be matched: it isn't posted, or it has its bank line already. Nothing "
                "was changed."
            )
    wallet_matching.require_transfer_entries(session, line, entries)
    total = sum(_amount_for_line(session, entry, line) for entry in entries)
    if total != line.amount_cents:
        raise BookkeepingError(
            f"The entries come to {dollars(total)}, but the bank line is {dollars(line.amount_cents)}. Nothing was "
            "changed."
        )
    also = [(half, entry) for entry in entries if (half := wallet_matching.half_in_same_entry(session, line, entry))]
    _reconcile(session, user, line, entries)
    for half, entry in also:
        _reconcile(session, user, half, [entry])
    return line


@dataclass(frozen=True)
class LineSplit:
    """One part of a bank line coded by hand. ``amount_cents`` is this part's share of the line, positive in the
    line's direction; a negative part goes the other way (for example a fee eBay gave back inside a refund)."""

    account_id: int
    amount_cents: int
    description: str


def create_from_line(
    session: Session,
    user: User | None,
    line: FeedLine,
    account_id: int,
    description: str,
    save_rule_pattern: str = "",
    contact_id: int | None = None,
) -> JournalEntry:
    """B7 B, no match: Jesse codes the line to one account (expense, income, transfer, partner money, or 9000 with a
    note). The entry is posted and reconciled at once. ``save_rule_pattern`` remembers it as a suggestion;
    ``contact_id`` is who was paid or paid us (Reconcile's "Who")."""
    entry = create_split_from_line(
        session, user, line, [LineSplit(account_id, abs(line.amount_cents), description)], contact_id
    )
    if save_rule_pattern.strip():
        save_rule(session, user, save_rule_pattern, account_id, description)
    return entry


def create_split_from_line(
    session: Session, user: User | None, line: FeedLine, splits: list[LineSplit], contact_id: int | None = None
) -> JournalEntry:
    """B7 D 'EBAY C': one bank line booked across several accounts, e.g. a refund eBay charged to the bank:
    4000 and 4110 for the refund, a negative part for the fee eBay returned to 6041."""
    require(user, "code bank lines", Permission.POST)
    _require_unmatched(line)
    show = _show_to_wrap_up(session, line)
    if show is not None:
        raise BookkeepingError(
            f"This looks like a payment at {show.name}, which isn't in the books yet. Wrap that event up first, and "
            "then match this line to it. Booking it here too would count it twice."
        )
    if contact_id is not None and session.get(Contact, contact_id) is None:
        raise BookkeepingError("This contact isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    if not splits:
        raise BookkeepingError("Give at least one account for the line.")
    for split in splits:
        target = session.get(Account, split.account_id)
        if target is None or target.id == line.account_id:
            raise BookkeepingError("Pick the accounts this line belongs to (not the bank account itself).")
        if not split.description.strip() or split.amount_cents == 0:
            raise BookkeepingError("Every part needs a description and an amount.")
    wallet_matching.require_right_accounts(session, line, {split.account_id for split in splits})
    if sum(split.amount_cents for split in splits) != abs(line.amount_cents):
        raise BookkeepingError(
            f"The parts add up to {dollars(sum(s.amount_cents for s in splits))}, but the bank line is "
            f"{dollars(abs(line.amount_cents))}. Nothing was saved."
        )
    if len(splits) == 1:
        sale_fee = wallet_matching.book_fee_on_sale(session, user, line, splits[0].account_id)
        if sale_fee is not None:
            _reconcile(session, user, line, [sale_fee])
            return sale_fee
    money_in = line.amount_cents > 0
    lines = [_signed_line(line.account_id, line.amount_cents, splits[0].description)]
    lines += [
        _signed_line(split.account_id, -split.amount_cents if money_in else split.amount_cents, split.description)
        for split in splits
    ]
    only_transfers = all(session.get(Account, split.account_id).is_money_account for split in splits)
    entry = book(
        session,
        user,
        entry_date=line.line_date,
        reference=line.description,
        source=EntrySource.TRANSFER if only_transfers else EntrySource.BANK,
        lines=lines,
        contact_id=contact_id,
        post_now=True,
    )
    _reconcile(session, user, line, [entry])
    return entry


def _signed_line(account_id: int, debit_positive_cents: int, description: str) -> LineInput:
    """Positive = debit, negative = credit."""
    if debit_positive_cents >= 0:
        return LineInput(account_id, debit_cents=debit_positive_cents, description=description)
    return LineInput(account_id, credit_cents=-debit_positive_cents, description=description)


@dataclass(frozen=True)
class MatchCandidate:
    """A booked entry a statement line could confirm, with its amount on the line's account."""

    entry_id: int
    entry_date: date
    reference: str
    amount_cents: int


def match_candidates(session: Session, line: FeedLine) -> list[MatchCandidate]:
    """Reconcile's "Find & Match": unreconciled entries on the line's account within 60 days of it, the closest
    amount first, then the closest date. Several can be picked together when they add up to the line."""
    entries = session.scalars(
        select(JournalEntry)
        .join(JournalLine)
        .where(
            JournalLine.account_id == line.account_id,
            JournalEntry.entry_date.between(
                line.line_date - FIND_AND_MATCH_WINDOW, line.line_date + FIND_AND_MATCH_WINDOW
            ),
        )
        .distinct()
    ).all()
    candidates = [
        MatchCandidate(entry.id, entry.entry_date, entry.reference, _amount_for_line(session, entry, line))
        for entry in entries
        if _is_matchable(session, entry, line.account_id)
    ]
    candidates.sort(
        key=lambda c: (abs(c.amount_cents - line.amount_cents), abs((c.entry_date - line.line_date).days), c.entry_id)
    )
    return candidates[:FIND_AND_MATCH_LIMIT]


def set_note(session: Session, user: User | None, line: FeedLine, note: str) -> FeedLine:
    """Reconcile's Discuss tab: keep a note on a line, e.g. a question for the accountant."""
    require(user, "add notes to bank lines", Permission.KEEP_BOOKS)
    line.note = note.strip()
    audit.log(session, user, "feed.note", "feed_line", line.id, line.note)
    return line


def approve_suggested_matches(session: Session, user: User | None, account_id: int) -> int:
    """One click: confirm every unmatched line whose suggestion is a booked entry or payout. Returns the count.
    A flagged line waits for a person to look at it by itself."""
    require(user, "reconcile", Permission.POST)
    waiting = unmatched_lines(session, account_id)
    for line in waiting:
        if line.status != FeedLineStatus.UNMATCHED:
            continue  # its other half's entry confirmed it too
        suggestion = suggest(session, line) if not line.flag else None
        if suggestion is None or not suggestion.entry_ids:
            continue
        try:
            match_line(session, user, line, list(suggestion.entry_ids))
        except BookkeepingError:
            continue  # amounts differ or the entry is still a draft: it stays on the list for Jesse
    return sum(1 for line in waiting if line.status == FeedLineStatus.RECONCILED)


def auto_reconcile_payouts(session: Session, user: User | None) -> int:
    """B2 B: a posted payout matches its deposit on its own (payout ID in the text, same amount)."""
    matched = 0
    lines = session.scalars(select(FeedLine).where(FeedLine.status == FeedLineStatus.UNMATCHED)).all()
    for line in lines:
        payout = _payout_named_in(session, line)
        if payout is None or payout.status != PayoutStatus.POSTED or payout.net_cents != line.amount_cents:
            continue
        entry = session.get(JournalEntry, payout.entry_id)
        # Only a line on an account the payout is booked to: not one on a bank the business has since left.
        booked = entry is not None and line.account_id in {part.account_id for part in entry.lines}
        if booked and entry.status == EntryStatus.POSTED:
            _reconcile(session, user, line, [entry])
            matched += 1
    return matched


def _checked_pattern(session: Session, pattern: str, account_id: int) -> str:
    """A rule's text, upper-cased as statement lines are compared, once its account is known to exist."""
    if session.get(Account, account_id) is None:
        raise BookkeepingError(
            "This account isn't in the chart of accounts any more. Nothing was changed. Load this page again."
        )
    text = pattern.strip().upper()
    if not text:
        raise BookkeepingError("A bank rule needs the text to look for.")
    return text


def save_rule(session: Session, user: User | None, pattern: str, account_id: int, description: str) -> MatchRule:
    require(user, "save rules", Permission.SET_UP_BOOKS)
    rule = MatchRule(
        pattern=_checked_pattern(session, pattern, account_id),
        account_id=account_id,
        description=description,
        created_by_id=user.id if user else None,
    )
    session.add(rule)
    session.flush()
    audit.log(session, user, "rule.create", "match_rule", rule.id, f"{rule.pattern} -> {account_id}")
    return rule


def update_rule(
    session: Session, user: User | None, rule_id: int, pattern: str, account_id: int, description: str
) -> MatchRule:
    require(user, "change rules", Permission.SET_UP_BOOKS)
    rule = _rule(session, rule_id)
    rule.pattern = _checked_pattern(session, pattern, account_id)
    rule.account_id = account_id
    rule.description = description
    session.flush()
    audit.log(session, user, "rule.update", "match_rule", rule.id, f"{rule.pattern} -> {account_id}")
    return rule


def delete_rule(session: Session, user: User | None, rule_id: int) -> None:
    """A rule only suggests; nothing booked points to it, so it can go."""
    require(user, "delete rules", Permission.SET_UP_BOOKS)
    rule = _rule(session, rule_id)
    audit.log(session, user, "rule.delete", "match_rule", rule.id, f"{rule.pattern} -> {rule.account_id}")
    session.delete(rule)
    session.flush()


def _rule(session: Session, rule_id: int) -> MatchRule:
    rule = session.get(MatchRule, rule_id)
    if rule is None:
        raise BookkeepingError("This bank rule is gone already. Nothing was changed. Load this page again.")
    return rule


def unmatched_lines(session: Session, account_id: int | None = None) -> list[FeedLine]:
    query = (
        select(FeedLine).where(FeedLine.status == FeedLineStatus.UNMATCHED).order_by(FeedLine.line_date, FeedLine.id)
    )
    if account_id is not None:
        query = query.where(FeedLine.account_id == account_id)
    return list(session.scalars(query))


@dataclass(frozen=True)
class ReconcileSummary:
    account_id: int
    statement_balance_cents: int | None
    statement_date: str | None
    book_balance_cents: int
    unmatched_count: int

    @property
    def difference_cents(self) -> int | None:
        if self.statement_balance_cents is None:
            return None
        return self.statement_balance_cents - self.book_balance_cents


def reconcile_summary(session: Session, account_id: int) -> ReconcileSummary:
    """B7 C: statement balance, balance in the books, lines not yet matched. The difference must be zero."""
    latest = _closing_line(session, account_id, date.max)
    balance_cents = latest.balance_cents if latest else None
    balance_date = latest.line_date if latest else None
    live = session.scalars(select(BankConnection).where(BankConnection.account_id == account_id)).first()
    if live is not None and live.balance_date and (balance_date is None or live.balance_date >= balance_date):
        balance_cents, balance_date = _live_balance_at(session, live, live.balance_date), live.balance_date
    return ReconcileSummary(
        account_id=account_id,
        statement_balance_cents=balance_cents,
        statement_date=balance_date.isoformat() if balance_date else None,
        book_balance_cents=book_balance_cents(session, account_id),
        unmatched_count=len(unmatched_lines(session, account_id)),
    )


def bank_balance_at(session: Session, account_id: int, day: date) -> int | None:
    """What the bank says the account held at the end of ``day``; None when no statement or live feed tells.

    A statement that gives a balance for that very day is the bank's own word, unless the live feed has lines that
    day which the statement doesn't. A live feed gives only the balance of when it last read the bank, so that one is
    worked back to ``day``."""
    live = session.scalars(select(BankConnection).where(BankConnection.account_id == account_id)).first()
    if live is not None and live.balance_date and live.start_date <= day <= live.balance_date:
        if day < live.balance_date and _statement_covers(session, account_id, day):
            return _closing_line(session, account_id, day).balance_cents
        return _live_balance_at(session, live, day)
    line = _closing_line(session, account_id, day)
    return line.balance_cents if line else None


def _statement_covers(session: Session, account_id: int, day: date) -> bool:
    lines = session.scalars(select(FeedLine).where(FeedLine.account_id == account_id, FeedLine.line_date == day)).all()
    return bool(lines) and all(line.balance_cents is not None for line in lines)


def _live_balance_at(session: Session, live: BankConnection, day: date) -> int:
    """The live balance less the lines after ``day`` that are in it. Lines dated after the feed last read the bank are
    not in it. Nor are lines of that same day that only a statement imported since then has; those come on top when
    ``day`` is the day the feed last read the bank."""
    balance_cents = live.balance_cents
    lines = session.scalars(
        select(FeedLine).where(
            FeedLine.account_id == live.account_id, FeedLine.line_date.between(day, live.balance_date)
        )
    )
    for line in lines:
        came_since = (
            line.line_date == live.balance_date
            and line.external_id is None
            and (live.last_synced_at is None or as_utc(line.imported_at) > as_utc(live.last_synced_at))
        )
        if came_since and day == live.balance_date:
            balance_cents += line.amount_cents
        elif not came_since and line.line_date > day:
            balance_cents -= line.amount_cents
    return balance_cents


def _closing_line(session: Session, account_id: int, up_to: date) -> FeedLine | None:
    """The statement line whose balance closes the last day with a balance, no later than ``up_to``.

    Several lines can share that day. The closing one is the line no other line follows: for a line M that came
    after L, M's balance minus M's amount is L's balance. When the balances cannot tell (none given, or a tie),
    the lowest id wins, because bank CSVs list the newest line first and are imported in file order."""
    with_balance = (FeedLine.account_id == account_id, FeedLine.balance_cents.is_not(None), FeedLine.line_date <= up_to)
    last_day = session.scalar(select(func.max(FeedLine.line_date)).where(*with_balance))
    if last_day is None:
        return None
    same_day = session.scalars(
        select(FeedLine).where(*with_balance, FeedLine.line_date == last_day).order_by(FeedLine.id)
    ).all()
    opening_balances = {line.balance_cents - line.amount_cents for line in same_day}
    closing = [line for line in same_day if line.balance_cents not in opening_balances]
    return closing[0] if len(closing) == 1 else same_day[0]


def book_balance_cents(session: Session, account_id: int) -> int:
    """Debits minus credits of every booked (posted, reconciled or locked) line on the account."""
    total = session.scalar(
        select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0))
        .join(JournalEntry)
        .where(JournalLine.account_id == account_id, JournalEntry.status.in_(BOOKED_STATUSES))
    )
    return int(total)


def _reconcile(session: Session, user: User | None, line: FeedLine, entries: list[JournalEntry]) -> None:
    for entry in entries:
        session.add(FeedMatch(feed_line_id=line.id, entry_id=entry.id))
        if entry.status == EntryStatus.POSTED:
            entry.status = EntryStatus.RECONCILED
        payout = session.scalars(select(Payout).where(Payout.entry_id == entry.id)).first()
        if payout is not None:
            payout.status = PayoutStatus.RECONCILED
    line.status = FeedLineStatus.RECONCILED
    session.flush()
    audit.log(session, user, "feed.reconcile", "feed_line", line.id, f"entries {[e.id for e in entries]}")


def _payout_named_in(session: Session, line: FeedLine) -> Payout | None:
    """B7 D: 'EBAY COM ... PAYMENTS ... P[payout ID]'. The payout ID appears in the text."""
    text = line.description.upper()
    payouts = session.scalars(select(Payout).where(Payout.status != PayoutStatus.RECONCILED)).all()
    return next((payout for payout in payouts if payout.payout_ref.upper() in text), None)


def _same_amount_entries(session: Session, line: FeedLine) -> list[JournalEntry]:
    """The nearest date first. A transfer the other account's statement confirmed may be a few days further away."""
    window = wallet_matching.TRANSFER_WINDOW
    amounts = {line.amount_cents}
    half = wallet_matching.other_half(session, line)
    if half is not None:  # one entry can cover a payment and its fee together (half_in_same_entry)
        amounts.add(line.amount_cents + half.amount_cents)
    # The database picks out the few entries with the right amount: a busy account has hundreds in these two weeks.
    right_amount = (
        select(JournalLine.entry_id)
        .join(JournalEntry)
        .where(
            JournalLine.account_id == line.account_id,
            JournalEntry.status.in_(BOOKED_STATUSES),
            JournalEntry.entry_date.between(line.line_date - window, line.line_date + window),
        )
        .group_by(JournalLine.entry_id)
        .having(func.sum(JournalLine.debit_cents - JournalLine.credit_cents).in_(amounts))
    )
    candidates = session.scalars(
        select(JournalEntry).where(JournalEntry.id.in_(right_amount)).order_by(JournalEntry.id)
    ).all()
    matching = [
        entry
        for entry in candidates
        if _confirms(session, entry, line)
        and (
            abs(entry.entry_date - line.line_date) <= SAME_AMOUNT_WINDOW
            or wallet_matching.waits_for_other_side(session, entry, line.account_id)
        )
    ]
    matching.sort(key=lambda entry: abs((entry.entry_date - line.line_date).days))
    return matching


def _confirms(session: Session, entry: JournalEntry | None, line: FeedLine) -> bool:
    return (
        entry is not None
        and _is_matchable(session, entry, line.account_id)
        and _amount_for_line(session, entry, line) == line.amount_cents
        and wallet_matching.may_suggest(session, line, entry)
    )


def _show_to_wrap_up(session: Session, line: FeedLine) -> CardShow | None:
    """The card show without its final OK where the same amount was paid, on this account and around this date.
    A fee or a transfer is no payment, whatever its amount."""
    if line.role:
        return None
    for show in show_posting.shows_to_wrap_up(session):
        if abs(show.show_date - line.line_date) <= SAME_AMOUNT_WINDOW and any(
            _amount_on_account(entry, line.account_id) == line.amount_cents
            for entry in show_posting.waiting(session, show)
        ):
            return show
    return None


def _waiting_draft(session: Session, line: FeedLine) -> JournalEntry | None:
    """The draft nearest to the line's date with the same amount on its account. Entries only match once posted."""
    window = (line.line_date - SAME_AMOUNT_WINDOW, line.line_date + SAME_AMOUNT_WINDOW)
    drafts = session.scalars(
        select(JournalEntry)
        .join(JournalLine)
        .where(
            JournalLine.account_id == line.account_id,
            JournalEntry.status == EntryStatus.DRAFT,
            JournalEntry.entry_date.between(*window),
        )
        .group_by(JournalEntry.id)
        .having(func.sum(JournalLine.debit_cents - JournalLine.credit_cents) == line.amount_cents)
    )
    return min(drafts, key=lambda entry: (abs(entry.entry_date - line.line_date), entry.id), default=None)


def _matching_rule(session: Session, line: FeedLine) -> MatchRule | None:
    text = line.description.upper()
    rules = session.scalars(select(MatchRule).order_by(func.length(MatchRule.pattern).desc())).all()
    return next((rule for rule in rules if rule.pattern in text), None)


def _is_matchable(session: Session, entry: JournalEntry, account_id: int) -> bool:
    """Posted entries, and entries from Xero or QuickBooks no feed line has matched yet: bank lines from before go-live
    confirm what came over from there (B10 D). And a transfer that only the other account has confirmed."""
    if entry.status == EntryStatus.POSTED:
        return not _is_voided(session, entry)
    if wallet_matching.waits_for_other_side(session, entry, account_id):
        return True
    if entry.source not in HISTORY_SOURCES:
        return False
    return session.scalar(select(func.count(FeedMatch.id)).where(FeedMatch.entry_id == entry.id)) == 0


def _is_voided(session: Session, entry: JournalEntry) -> bool:
    """Taken back on its own date, or the mirror image that did so: together they never happened, so no bank line is
    about either. A reversal on another date can be money that really came back, so both still match."""
    other_id = entry.reversed_by_entry_id or entry.reverses_entry_id
    return other_id is not None and session.get(JournalEntry, other_id).entry_date == entry.entry_date


def _amount_for_line(session: Session, entry: JournalEntry, line: FeedLine) -> int:
    """What the entry says about this line: its amount on the account, or the line's own part of a sale and its fee."""
    if wallet_matching.half_in_same_entry(session, line, entry) is not None:
        return line.amount_cents
    return _amount_on_account(entry, line.account_id)


def _amount_on_account(entry: JournalEntry, account_id: int) -> int:
    return sum(line.debit_cents - line.credit_cents for line in entry.lines if line.account_id == account_id)


def _require_unmatched(line: FeedLine) -> None:
    if line.status != FeedLineStatus.UNMATCHED:
        raise BookkeepingError("This bank line has its match already. Nothing was changed. Load this page again.")
