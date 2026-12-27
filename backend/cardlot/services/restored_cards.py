"""After a restore (#263): the cards that were sold, listed, added, traded or lost since the backup. The world outside
didn't go back, so each is on a list until someone has settled it. Until then it can't be listed or sold as if nothing
had happened, and the hold on eBay can't be lifted (services/restore_pending.py).

The list comes from the ZIP saved just before the restore, read without SQLAlchemy: it is a file, not the books.
"""

from __future__ import annotations

import sqlite3
import tempfile
import zipfile
from contextlib import closing
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy import event, inspect, select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardStatus, Channel, RestoredCard, RestoreNote, User, utcnow
from ..money import dollars
from ..permissions import Permission, require
from .backup_zip import DATABASE_IN_ZIP

STATUS_WORDS = {
    CardStatus.HOLD: "on Hold",
    CardStatus.LISTED: "listed",
    CardStatus.AT_GRADER: "at the grader",
    CardStatus.WITH_SELLER: "with a seller",
    CardStatus.SOLD: "sold",
    CardStatus.LOST: "lost or gone",
    CardStatus.GIVEN_AWAY: "given away",
    CardStatus.OPENED: "opened",
}
CHANNEL_WORDS = {
    Channel.EBAY: " on eBay",
    Channel.WHATNOT: " on Whatnot",
    Channel.DIRECT: " directly",
    Channel.IN_PERSON: " in person",
    Channel.TRADE: " in a trade",
    Channel.CONSIGNMENT: " by a seller",
}
BLOCKED = (CardStatus.LISTED, CardStatus.SOLD)
WHAT_LENGTH = 255


@dataclass(frozen=True)
class CardThen:
    """A card in one of the two databases."""

    serial: str
    description: str
    status: CardStatus
    group_count: int
    ebay_item_id: str


def compare(session: Session, note: RestoreNote, saved_first: Path, *, undo: bool) -> None:
    """Make the list for a restore just done. ``undo``: today came back over an older day, so a card that moved on
    in between (Hold then, sold now) is right as it is; only what was done during the restore is listed.
    Without a ZIP, as on a new PC, ``note.compared`` stays off and the screen asks to check the cards by hand."""
    if not zipfile.is_zipfile(saved_first):
        return
    with tempfile.TemporaryDirectory() as scratch, zipfile.ZipFile(saved_first) as archive:
        with closing(sqlite3.connect(archive.extract(DATABASE_IN_ZIP, scratch))) as books:
            before, sales = _cards(books), _last_sales(books)
    if not before:
        return  # a new PC: nothing newer to compare with
    now = {card.serial: card for card in session.scalars(select(Card))}
    for serial, was in before.items():
        card = now.get(serial)
        what = _what_happened(was, card, sales.get(serial, ""), undo)
        if what:
            session.add(
                RestoredCard(
                    note_id=note.id,
                    card_id=card.id if card else None,
                    serial=serial,
                    description=was.description,
                    was_status=was.status,
                    what=what[:WHAT_LENGTH],
                )
            )
    note.compared = True
    session.flush()


def open_cards(session: Session) -> list[RestoredCard]:
    """Still to settle, from the latest restore: an earlier one's books are gone."""
    latest = select(RestoreNote.id).order_by(RestoreNote.id.desc()).limit(1).scalar_subquery()
    return list(
        session.scalars(
            select(RestoredCard)
            .where(RestoredCard.note_id == latest, RestoredCard.settled_at.is_(None))
            .order_by(RestoredCard.serial)
        )
    )


def settle(session: Session, user: User, row_id: int) -> None:
    """Someone looked at the card in hand and says the books are right about it, or that they will put it right."""
    require(user, "settle cards after a restore", Permission.ACCOUNT)
    row = next((row for row in open_cards(session) if row.id == row_id), None)
    if row is None:
        raise NotFound("That card isn't on the list any more.")
    _settle(session, row, user)
    session.flush()


def guard(factory: sessionmaker[Session]) -> None:
    """In every save made with ``factory``: a card still on the list can't be listed or sold, on any screen. Entering
    again what happened to it before the restore is what settles it."""

    @event.listens_for(factory, "before_flush")
    def _before_flush(session: Session, _context: object, _instances: object) -> None:
        moved = [
            card
            for card in session.dirty
            if isinstance(card, Card) and inspect(card).attrs.status.history.has_changes()
        ]
        if not moved:
            return
        with session.no_autoflush:
            waiting = {row.card_id: row for row in open_cards(session)}
        for card in moved:
            row = waiting.get(card.id)
            if row is None:
                continue
            if card.status == row.was_status:
                _settle(session, row, None)
            elif card.status in BLOCKED:
                raise BookkeepingError(
                    f"{card.serial} is still to be checked after the restore: {row.what} Settle it in "
                    "Settings › Backups first."
                )


def _settle(session: Session, row: RestoredCard, user: User | None) -> None:
    row.settled_at, row.settled_by = utcnow(), user.username if user else ""
    audit.log(session, user, "backup.card_settled", "card", row.card_id, f"{row.serial}: {row.what}")


def _what_happened(was: CardThen, card: Card | None, sale: str, undo: bool) -> str:
    """In words, or "" when nothing is to be checked."""
    if card is None:
        ended_as = "" if was.status == CardStatus.HOLD else f" It was {sale or STATUS_WORDS[was.status]}."
        return f"Added after the backup, so it isn't in CARDLOT now.{ended_as} Add it again: it gets a new number."
    if was.status != card.status:
        if undo and (was.status == CardStatus.HOLD or card.status == CardStatus.SOLD):
            return ""
        return f"It was {sale or STATUS_WORDS[was.status]}. CARDLOT now has it {STATUS_WORDS[card.status]}."
    fewer = card.group_count - was.group_count
    if fewer and not (undo and fewer < 0):
        return f"There were {was.group_count:,} left of this group. CARDLOT now says {card.group_count:,}."
    if was.ebay_item_id and was.ebay_item_id != card.ebay_item_id and not undo:
        return f"It was listed on eBay again, as item {was.ebay_item_id}."
    return ""


def _cards(books: sqlite3.Connection) -> dict[str, CardThen]:
    rows = books.execute("SELECT serial, description, status, group_count, ebay_item_id FROM cards")
    return {
        serial: CardThen(serial, description, CardStatus[status], count, item_id)
        for serial, description, status, count, item_id in rows
    }


def _last_sales(books: sqlite3.Connection) -> dict[str, str]:
    """How each card was last sold, such as "sold on Dec 20 for $45.00 on eBay", so it can be entered again. Never
    who bought it."""
    rows = books.execute(
        "SELECT cards.serial, sales.sale_date, sale_items.price_cents, sales.channel FROM sale_items "
        "JOIN sales ON sales.id = sale_items.sale_id JOIN cards ON cards.id = sale_items.card_id "
        "WHERE cards.status = ? ORDER BY sales.id",
        (CardStatus.SOLD.name,),
    )
    return {
        serial: f"sold on {_day(sold_on)} for {dollars(price)}{_where(channel)}"
        for serial, sold_on, price, channel in rows
    }


def _where(saved: str) -> str:
    channel = Channel.saved_as(saved)
    return CHANNEL_WORDS.get(channel, "" if channel.place_id is None else " at one of your own places to sell")


def _day(written: str) -> str:
    day = date.fromisoformat(written)
    return f"{day:%b} {day.day}"
