"""Deleting a draft or reversing a posted entry from the bookkeeping screens, together with what it did to the cards.

An entry's lines on 1290 Card Inventory name the cards it moved: a debit brought a card in or raised its cost
(grading), a credit took one out. Undoing only the entry would leave 1290 and the cards apart, so the cards go back
too. When that can't be done cleanly, nothing is undone and the message names the card or the way out.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import (
    Card,
    CardPhoto,
    CardShowSale,
    CardStatus,
    EntrySource,
    EntryStatus,
    GradingSubmission,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValueMoveKind,
    Payout,
    Sale,
    SaleItemOutcome,
    User,
    WaitingSale,
    WhatnotShowCard,
)
from ..permissions import Permission, require
from . import accounts as acct
from . import business, consigned_sales, ledger
from .cards import GONE_STATUSES, SELLABLE_STATUSES, load_card, put_back, sold_in_app
from .low_value_cards import require_possible_pool

# The entries that move cards one line at a time. Those of a sale are undone through the sale itself.
CARD_MOVING_SOURCES = {EntrySource.PURCHASE, EntrySource.PARTNER, EntrySource.WRITE_OFF}


def delete_draft(session: Session, user: User | None, entry: JournalEntry, *, at_show: bool = False) -> None:
    """``at_show``: card_shows.py checks the low-value pile itself, once a corrected buy is in it."""
    added_to_pile = _added_to_pile(session, entry)
    if entry.status == EntryStatus.DRAFT:
        if not at_show:
            require(user, "delete drafts", Permission.KEEP_BOOKS)
        _undo_cards(session, entry)
        _delete_sales(session, entry)
    ledger.delete_draft(session, user, entry)
    if added_to_pile and not at_show:
        require_possible_pool(session)


def reverse_entry(
    session: Session, user: User | None, entry: JournalEntry, reversal_date: date, *, at_show: bool = False
) -> JournalEntry:
    _check_reversal_date(entry, reversal_date)
    reversal = ledger.reverse_entry(session, user, entry, reversal_date, at_show=at_show)
    _undo_cards(session, entry)
    session.flush()
    if _added_to_pile(session, entry) and not at_show:
        require_possible_pool(session)
    return reversal


def _added_to_pile(session: Session, entry: JournalEntry) -> bool:
    """The entry bought low-value cards. Others may have left the pile since, and they can't have come from nowhere."""
    added = select(LowValueMove.id).where(
        LowValueMove.entry_id == entry.id, LowValueMove.kind == LowValueMoveKind.ADDED
    )
    return session.scalars(added).first() is not None


def _undo_cards(session: Session, entry: JournalEntry) -> None:
    if entry.source == EntrySource.REFUND:
        raise BookkeepingError(
            f"'{entry.reference}' also changed a sale and its cards, so it can't be undone here. "
            "Correct it with a manual journal."
        )
    if session.scalars(
        select(Payout.id).where(or_(Payout.entry_id == entry.id, Payout.cogs_entry_id == entry.id))
    ).first():
        raise BookkeepingError(
            f"'{entry.reference}' belongs to a payout and its cards, so it can't be undone here. "
            "Correct it with a manual journal."
        )
    if entry.source == EntrySource.SALE:
        _undo_fees(session, entry)
        _undo_sales(session, entry)
    elif entry.source in CARD_MOVING_SOURCES:
        _undo_card_lines(session, entry)
    elif entry.source == EntrySource.CONSIGNMENT:
        consigned_sales.undo_lost(session, entry)


def _check_reversal_date(entry: JournalEntry, reversal_date: date) -> None:
    """Undoing something before it happened would take money out of an earlier month. And a year's profit split stands
    on the year's last day until it is taken back on that same day: any later, and that year is split twice."""
    if reversal_date < entry.entry_date:
        raise BookkeepingError(
            f"'{entry.reference}' is dated {entry.entry_date}, so it can't be reversed on {reversal_date}, before that."
        )
    is_split = entry.source == EntrySource.PARTNER and entry.reference.startswith(business.PROFIT_SPLIT_REFERENCE)
    # Starting balances taken out later would stand in the reports of the days between.
    if (is_split or entry.source == EntrySource.OPENING) and reversal_date != entry.entry_date:
        raise BookkeepingError(f"Reverse '{entry.reference}' on its own date, {entry.entry_date}.")


def _undo_sales(session: Session, entry: JournalEntry) -> None:
    for sale in _sales_of(session, entry):
        if sale.fee_entry_id is not None:
            raise BookkeepingError(
                f"The fee of '{entry.reference}' was added later, in 'Fee on sale {sale.id}'. Undo that entry first."
            )
        if (
            sale.shipping_refunded_cents
            or any(item.outcome != SaleItemOutcome.SOLD or item.refunded_cents for item in sale.items)
            or any(item.refunded_cents or item.returned for item in sale.pile_items)
        ):
            raise BookkeepingError(f"'{entry.reference}' has a refund or a cancellation, so it can't be undone here.")
        for item in sale.items:
            put_back(item.card, item.cost_cents)
            consigned_sales.sale_undone(item)
            item.outcome, item.refunded_cents = SaleItemOutcome.CANCELLED, item.price_cents
        for item in sale.pile_items:  # the cards go back by themselves: their move goes with the entry
            item.returned, item.refunded_cents, item.owner_cents = item.count, item.price_cents, 0
        sale.shipping_refunded_cents = sale.shipping_cents


def _undo_fees(session: Session, entry: JournalEntry) -> None:
    """A fee added after the sale (#272, part 5) leaves the sale with its entry, so it can be added again."""
    for sale in session.scalars(select(Sale).where(Sale.fee_entry_id == entry.id)):
        sale.fee_cents = sale.fee_entry_id = None
        for item in sale.items:
            item.net_after_fees_cents = None


def _delete_sales(session: Session, entry: JournalEntry) -> None:
    """A sale that was only ever a draft leaves no trace, like its entry. One that had waited for its payment (#272)
    waits again."""
    for logged in session.scalars(select(CardShowSale).where(CardShowSale.entry_id == entry.id)):
        session.delete(logged)
    for sale in _sales_of(session, entry):
        session.execute(update(WaitingSale).where(WaitingSale.paid_sale_id == sale.id).values(paid_sale_id=None))
        for item in sale.items:
            session.delete(item)
        session.delete(sale)
    session.flush()


def _sales_of(session: Session, entry: JournalEntry) -> list[Sale]:
    return list(session.scalars(select(Sale).where(Sale.entry_id == entry.id)))


def _undo_card_lines(session: Session, entry: JournalEntry) -> None:
    session.execute(delete(GradingSubmission).where(GradingSubmission.entry_id == entry.id))
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = [line for line in entry.lines if line.account_id == inventory_id and line.card_id is not None]
    for line in lines:
        card = load_card(session, line.card_id)
        if line.credit_cents:
            put_back(card, line.credit_cents)
            continue
        if _changed_later(session, card, entry):
            raise BookkeepingError(f"{card.serial} was sold or changed after '{entry.reference}'. Undo that first.")
        if line.is_grading:
            card.cost_cents -= line.debit_cents
            if card.status == CardStatus.AT_GRADER:
                card.status = CardStatus.HOLD
        else:
            _remove(session, card, line.debit_cents)


def _changed_later(session: Session, card: Card, entry: JournalEntry) -> bool:
    """Something newer that still stands was booked on the card, or it is gone without an entry (a Whatnot show)."""
    later = (
        select(JournalLine.id)
        .join(JournalEntry)
        .where(
            JournalLine.card_id == card.id,
            JournalEntry.id > entry.id,
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.reverses_entry_id.is_(None),
        )
    )
    return card.status in GONE_STATUSES or session.scalars(later).first() is not None


def _remove(session: Session, card: Card, cost_cents: int) -> None:
    """Take out a card that came in with the entry. Journal lines keep their amounts and words, and only lose the link
    to the card. Photo files stay on disk, so a restored backup still has them."""
    has_history = session.scalars(select(Card.id).where(Card.id == card.id, Card.id.in_(sold_in_app()))).first()
    in_a_show = session.scalars(select(WhatnotShowCard.id).where(WhatnotShowCard.card_id == card.id)).first()
    if has_history or in_a_show or card.status not in SELLABLE_STATUSES or card.cost_cents != cost_cents:
        raise BookkeepingError(
            f"{card.serial} has been in a sale or a show, or its cost has changed, so it can't be taken out again. "
            "Correct it with a manual journal."
        )
    session.execute(update(JournalLine).where(JournalLine.card_id == card.id).values(card_id=None))
    session.execute(delete(CardPhoto).where(CardPhoto.card_id == card.id))
    session.delete(card)
    session.flush()
