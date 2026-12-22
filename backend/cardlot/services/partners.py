"""Partner money and moves between our own money accounts (flowchart B6 C, B1 C, B7 C)."""

from __future__ import annotations

import enum
from datetime import date

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import Account, EntrySource, JournalEntry, User
from . import accounts as acct
from .booking import book
from .card_names import use_one_spelling
from .ledger import LineInput, require_approver, require_writer
from .purchases import NewCard, create_new_card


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
    partner: acct.Partner,
    contribution_type: ContributionType,
    value_cents: int,
    how_valued: str,
    post_now: bool = False,
) -> JournalEntry:
    """B6 C: every contribution names the partner, the type, the value and how the value was set."""
    require_writer(user, "record contributions")
    _check_value_and_reason(value_cents, how_valued)
    lines = [
        LineInput(
            acct.account_id(session, DEBIT_ACCOUNT_BY_CONTRIBUTION[contribution_type]),
            debit_cents=value_cents,
            description=how_valued,
        ),
        _capital_line(session, partner, value_cents, how_valued),
    ]
    return _book_partner(
        session, user, entry_date, f"Contribution {contribution_type.value} {partner.value}", lines, post_now
    )


def contribute_cards(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: acct.Partner,
    cards: list[NewCard],
    how_valued: str,
    post_now: bool = False,
) -> JournalEntry:
    """B6 C, type Cards: each card enters inventory at what the partner paid for it (Jesse's rule, not today's
    value); credit the partner's capital."""
    require_writer(user, "record contributions")
    total = sum(card.price_cents for card in cards)
    _check_value_and_reason(total, how_valued)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    created = [create_new_card(session, card, entry_date) for card in cards]
    use_one_spelling(session, user)
    lines = [
        LineInput(inventory_id, debit_cents=c.cost_cents, description=c.description, card_id=c.id) for c in created
    ]
    lines.append(_capital_line(session, partner, total, how_valued))
    return _book_partner(session, user, entry_date, f"Contribution cards {partner.value}", lines, post_now)


def record_draw(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: acct.Partner,
    amount_cents: int,
    agreement_note: str,
) -> JournalEntry:
    """B6 C: Jesse posts a draw and notes that all three agreed. Debit 3200/3210/3220, credit the bank."""
    require_approver(user, "record draws")
    _check_value_and_reason(amount_cents, agreement_note)
    lines = [
        LineInput(
            acct.account_id(session, acct.DRAWS_ACCOUNT_BY_PARTNER[partner]),
            debit_cents=amount_cents,
            description=agreement_note,
        ),
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), credit_cents=amount_cents, description=agreement_note),
    ]
    return _book_partner(session, user, entry_date, f"Draw {partner.value}", lines, post_now=True)


def pay_back_partner(
    session: Session,
    user: User | None,
    *,
    entry_date: date,
    partner: acct.Partner,
    amount_cents: int,
    post_now: bool = False,
) -> JournalEntry:
    """B6 B / B1 A: pay back mileage or out-of-pocket costs. Debit 2220, credit the bank."""
    require_writer(user, "record pay-backs")
    if amount_cents <= 0:
        raise BookkeepingError("A pay-back must be above zero.")
    description = f"Paid back to {partner.value}"
    lines = [
        LineInput(acct.account_id(session, acct.DUE_TO_MEMBER), debit_cents=amount_cents, description=description),
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), credit_cents=amount_cents, description=description),
    ]
    return _book_partner(session, user, entry_date, description, lines, post_now)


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
    """B7 C and B1 C: PayPal or Venmo to bank, bank to cash on hand and back. Never income or expense."""
    require_writer(user, "record transfers")
    from_account, to_account = session.get(Account, from_account_id), session.get(Account, to_account_id)
    if not from_account or not to_account or not (from_account.is_bank and to_account.is_bank):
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


def _capital_line(session: Session, partner: acct.Partner, amount_cents: int, description: str) -> LineInput:
    capital_id = acct.account_id(session, acct.CAPITAL_ACCOUNT_BY_PARTNER[partner])
    return LineInput(capital_id, credit_cents=amount_cents, description=description)


def _check_value_and_reason(amount_cents: int, reason: str) -> None:
    if amount_cents <= 0:
        raise BookkeepingError("The amount must be above zero.")
    if not reason.strip():
        raise BookkeepingError("Say how the value was set (or, for a draw, that all three partners agreed).")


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
