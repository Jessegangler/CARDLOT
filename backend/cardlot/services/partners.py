"""Partner money and moves between our own money accounts (flowchart B6 C, B1 C, B7 C).

``partner`` is an owner's key (models.Owner) everywhere here.
"""

from __future__ import annotations

import enum
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..errors import BookkeepingError, NotFound
from ..models import Account, EntrySource, JournalEntry, User
from ..permissions import Permission, require
from . import accounts as acct
from . import owner_accounts
from .booking import book
from .card_names import use_one_spelling
from .ledger import LineInput
from .purchases import NewCard, create_new_card
from .replace_entry import replace_entry, take_back


class ContributionType(enum.StrEnum):
    CASH = "cash"  # into the bank
    CASH_ON_HAND = "cash_on_hand"  # bills, for example to buy cards with at a show
    EQUIPMENT = "equipment"
    COMPUTER = "computer"
    SERVICES = "services"


# B6 C: what the partner put in is debited here; the partner's capital account is credited.
DEBIT_ACCOUNT_BY_CONTRIBUTION = {
    ContributionType.CASH: acct.BUSINESS_BANK,
    ContributionType.CASH_ON_HAND: acct.CASH_ON_HAND,
    ContributionType.EQUIPMENT: acct.EQUIPMENT_AND_TOOLS,
    ContributionType.COMPUTER: "1510",
    ContributionType.SERVICES: acct.SWEAT_EQUITY,
}


def record_contribution(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: str,
    contribution_type: ContributionType,
    value_cents: int,
    how_valued: str,
    post_now: bool = False,
) -> JournalEntry:
    """B6 C: every contribution names the partner, the type, the value and how the value was set."""
    require(user, "record contributions", Permission.KEEP_BOOKS)
    lines = _contribution_lines(session, partner, contribution_type, value_cents, how_valued)
    return _book_partner(session, user, entry_date, _contribution_words(contribution_type, partner), lines, post_now)


def record_contributions(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    contribution_type: ContributionType,
    amounts: Mapping[str, int],
    how_valued: str,
    post_now: bool = False,
) -> list[JournalEntry]:
    """Several partners put money in together, each their own amount. One entry for each, so every one of them can be
    changed by itself. A partner with 0 put nothing in."""
    put_in = {partner: cents for partner, cents in amounts.items() if cents}
    if not put_in:
        raise BookkeepingError("Type what at least one owner put in.")
    return [
        record_contribution(
            session,
            user,
            entry_date=entry_date,
            partner=partner,
            contribution_type=contribution_type,
            value_cents=cents,
            how_valued=how_valued,
            post_now=post_now,
        )
        for partner, cents in put_in.items()
    ]


@dataclass(frozen=True)
class Contribution:
    entry: JournalEntry
    partner: str
    contribution_type: ContributionType
    value_cents: int
    how_valued: str


def contributions(session: Session) -> list[Contribution]:
    """What the partners put in with ``record_contribution`` and still stands, newest first. Their own cards are not in
    it: those are changed in the inventory."""
    entries = session.scalars(
        select(JournalEntry)
        .where(JournalEntry.source == EntrySource.PARTNER, JournalEntry.reversed_by_entry_id.is_(None))
        .options(selectinload(JournalEntry.lines))
        .order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
    )
    type_of = {acct.find_account_id(session, code): kind for kind, code in DEBIT_ACCOUNT_BY_CONTRIBUTION.items()}
    partner_of = {
        acct.find_account_id(session, owner.capital_code): owner.key for owner in owner_accounts.all_owners(session)
    }
    found = []
    for entry in entries:
        came_in = [line for line in entry.lines if line.debit_cents and line.account_id in type_of]
        capital = [line for line in entry.lines if line.credit_cents and line.account_id in partner_of]
        if len(entry.lines) == 2 and came_in and capital:
            kind, partner = type_of[came_in[0].account_id], partner_of[capital[0].account_id]
            found.append(Contribution(entry, partner, kind, capital[0].credit_cents, capital[0].description))
    return found


def change_contribution(
    session: Session,
    user: User | None,
    entry_id: int,
    *,
    entry_date: date,
    partner: str,
    contribution_type: ContributionType,
    value_cents: int,
    how_valued: str,
) -> JournalEntry:
    require(user, "change contributions", Permission.KEEP_BOOKS)
    entry = _load_contribution(session, entry_id)
    lines = _contribution_lines(session, partner, contribution_type, value_cents, how_valued)
    words = _contribution_words(contribution_type, partner)
    return replace_entry(session, user, entry, entry_date=entry_date, reference=words, lines=lines)


def undo_contribution(session: Session, user: User | None, entry_id: int) -> None:
    require(user, "undo contributions", Permission.KEEP_BOOKS)
    take_back(session, user, _load_contribution(session, entry_id))


def _load_contribution(session: Session, entry_id: int) -> JournalEntry:
    entry = next((each.entry for each in contributions(session) if each.entry.id == entry_id), None)
    if entry is None:
        raise NotFound("That contribution does not exist, or it was changed or undone already.")
    return entry


def _contribution_words(contribution_type: ContributionType, partner: str) -> str:
    return f"Contribution {contribution_type.value} {partner}"


def _contribution_lines(
    session: Session, partner: str, contribution_type: ContributionType, value_cents: int, how_valued: str
) -> list[LineInput]:
    _check_value_and_reason(value_cents, how_valued)
    came_in = acct.account_id(session, DEBIT_ACCOUNT_BY_CONTRIBUTION[contribution_type])
    return [
        LineInput(came_in, debit_cents=value_cents, description=how_valued),
        _capital_line(session, partner, value_cents, how_valued),
    ]


def contribute_cards(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: str,
    cards: list[NewCard],
    how_valued: str,
    post_now: bool = False,
) -> JournalEntry:
    """B6 C, type Cards: each card enters inventory at what the partner paid for it (Jesse's rule, not today's
    value); credit the partner's capital."""
    require(user, "record contributions", Permission.KEEP_BOOKS)
    total = sum(card.price_cents for card in cards)
    _check_value_and_reason(total, how_valued)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    created = [create_new_card(session, card, entry_date) for card in cards]
    use_one_spelling(session, user)
    lines = [
        LineInput(inventory_id, debit_cents=c.cost_cents, description=c.description, card_id=c.id) for c in created
    ]
    lines.append(_capital_line(session, partner, total, how_valued))
    return _book_partner(session, user, entry_date, f"Contribution cards {partner}", lines, post_now)


def record_draw(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: str,
    amount_cents: int,
    agreement_note: str,
) -> JournalEntry:
    """B6 C: the approver posts a draw and notes that every owner agreed. Debit their draws account, credit the bank."""
    require(user, "record draws", Permission.POST)
    _check_value_and_reason(amount_cents, agreement_note)
    lines = [
        LineInput(
            owner_accounts.draws_account_id(session, owner_accounts.owner_by_key(session, partner)),
            debit_cents=amount_cents,
            description=agreement_note,
        ),
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), credit_cents=amount_cents, description=agreement_note),
    ]
    return _book_partner(session, user, entry_date, f"Draw {partner}", lines, post_now=True)


def pay_back_partner(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: str,
    amount_cents: int,
    post_now: bool = False,
) -> JournalEntry:
    """B6 B / B1 A: pay back mileage or out-of-pocket costs. Debit 2220, credit the bank."""
    require(user, "record pay-backs", Permission.KEEP_BOOKS)
    if amount_cents <= 0:
        raise BookkeepingError("A pay-back must be above zero.")
    owner_accounts.owner_by_key(session, partner)
    description = paid_back_words(partner)
    lines = [
        LineInput(acct.account_id(session, acct.DUE_TO_MEMBER), debit_cents=amount_cents, description=description),
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), credit_cents=amount_cents, description=description),
    ]
    return _book_partner(session, user, entry_date, description, lines, post_now)


def paid_back_words(partner: str) -> str:
    """The reference says to whom: every owner's pay-backs are in the one account 2220."""
    return f"Paid back to {partner}"


def record_transfer(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    from_account_id: int,
    to_account_id: int,
    amount_cents: int,
    post_now: bool = False,
) -> JournalEntry:
    """B7 C and B1 C: PayPal or Venmo to bank, bank to cash on hand and back, or to pay off a credit card.
    Never income or expense."""
    require(user, "record transfers", Permission.KEEP_BOOKS)
    from_account, to_account = session.get(Account, from_account_id), session.get(Account, to_account_id)
    if not from_account or not to_account or not (from_account.is_money_account and to_account.is_money_account):
        raise BookkeepingError("A transfer moves money between our own money accounts only.")
    if from_account_id == to_account_id or amount_cents <= 0:
        raise BookkeepingError("Pick two different accounts and an amount above zero.")
    description = f"Transfer {from_account.name} to {to_account.name}"
    lines = [
        LineInput(to_account_id, debit_cents=amount_cents, description=description),
        LineInput(from_account_id, credit_cents=amount_cents, description=description),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=description,
        source=EntrySource.TRANSFER,
        lines=lines,
        post_now=post_now,
    )


def _capital_line(session: Session, partner: str, amount_cents: int, description: str) -> LineInput:
    capital_id = owner_accounts.capital_account_id(session, owner_accounts.owner_by_key(session, partner))
    return LineInput(capital_id, credit_cents=amount_cents, description=description)


def _check_value_and_reason(amount_cents: int, reason: str) -> None:
    if amount_cents <= 0:
        raise BookkeepingError("The amount must be above zero.")
    if not reason.strip():
        raise BookkeepingError("Say how the value was set (or, for a draw, that every owner agreed).")


def _book_partner(
    session: Session, user: User | None, entry_date: date, reference: str, lines: list[LineInput], post_now: bool
) -> JournalEntry:
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.PARTNER,
        lines=lines,
        post_now=post_now,
    )
