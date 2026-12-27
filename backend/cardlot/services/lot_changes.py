"""Splitting, joining and renaming lots.

A lot is a name on its cards, on the low-value moves made for it, and on its part of the low-value pile. So none of this
books anything or changes what the lots cost together: only names move. A lot is still one purchase, so lots bought on
different days can't be joined. Undo puts the same cards, moves and amounts back.
"""

from __future__ import annotations

import json
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, Figures, NotFound
from ..models import Card, LotChange, LotChangeKind, LowValueLotShare, LowValueMove, User
from ..money import dollars
from ..permissions import Permission, require
from . import lot_shares
from .card_names import name_key
from .known_names import DELETED_NAME
from .lot_history import lot_changes
from .lots import lot_figures

# What is marked by hand for one lot: its name, cost and number of cards. None when there is nothing.
Marked = list | None


def split_lot(
    session: Session,
    user: User | None,
    *,
    lot: str,
    new_lot: str,
    card_ids: Sequence[int],
    low_value_cost_cents: int = 0,
    low_value_cards: int | None = None,
) -> LotChange:
    """Cards of ``lot``, and part of its amount in low-value cards, go to a lot of their own."""
    require(user, "split lots", Permission.BULK_CHANGE)
    if not _exists(session, lot):
        raise BookkeepingError(f'There is no lot called "{lot}".')
    new_lot = _new_name(session, new_lot)
    cards = _cards_of(session, lot)
    going = [card for card in cards if card.id in set(card_ids)]
    if len(going) != len(set(card_ids)):
        raise BookkeepingError(f'Some of these cards are not in "{lot}" anymore. Open the lot again.')
    share = lot_shares.lot_shares(session).get(name_key(lot), lot_shares.LotShare(lot, 0, None))
    if not going and not low_value_cost_cents:
        raise BookkeepingError("Choose the cards for the new lot, or how much of the low-value cards goes along.")
    if not 0 <= low_value_cost_cents <= share.cost_cents:
        raise BookkeepingError(f'"{lot}" has {dollars(share.cost_cents)} in low-value cards.', Figures.COST)
    if low_value_cards is not None and (low_value_cards < 1 or not low_value_cost_cents):
        raise BookkeepingError("Type both how many low-value cards go along and what they cost, or neither.")
    if low_value_cost_cents and share.cards is not None:
        if low_value_cards is None:
            raise BookkeepingError(f"The low-value cards of this lot were counted: {share.cards:,}. Say how many go.")
        if low_value_cards > share.cards:
            raise BookkeepingError(f'Only {share.cards:,} low-value cards are left from "{lot}".')
    if len(going) == len(cards) and low_value_cost_cents == share.cost_cents:
        raise BookkeepingError("That is the whole lot. Rename it instead.")
    figures = next(each for each in lot_figures(session) if name_key(each.lot) == name_key(lot))
    bought = figures.logged_paid_cents + figures.low_value_cost_cents
    keys = (name_key(lot), name_key(new_lot))
    before = _marked(session, keys)
    if low_value_cost_cents:
        _, old_cost, old_cards = before[keys[0]] or [lot, 0, 0]
        left = None if old_cards is None else old_cards - low_value_cards
        _mark(session, keys[0], [lot, old_cost - low_value_cost_cents, left])
        _mark(session, keys[1], [new_lot, low_value_cost_cents, low_value_cards])
    for card in going:
        card.lot = new_lot
    return _save(session, user, LotChangeKind.SPLIT, lot, new_lot, going, [], before, bought_cents=bought)


def rename_lot(session: Session, user: User | None, *, lot: str, new_name: str) -> LotChange:
    require(user, "rename lots", Permission.BULK_CHANGE)
    if " ".join(new_name.split()) == lot:
        raise BookkeepingError("That is its name already.")
    return _move_all(session, user, LotChangeKind.RENAME, lot, _new_name(session, new_name, renaming=lot))


def join_lots(session: Session, user: User | None, *, lot: str, into: str) -> LotChange:
    """One purchase that got two names. ``into`` keeps its name, and the amounts in low-value cards are added up."""
    require(user, "join lots", Permission.BULK_CHANGE)
    if name_key(lot) == name_key(into):
        raise BookkeepingError("Choose another lot to join it with.")
    if not _exists(session, into):
        raise BookkeepingError(f'There is no lot called "{into}".')
    days = {card.purchase_date for name in (lot, into) for card in _cards_of(session, name) if card.purchase_date}
    if len(days) > 1:
        listed = ", ".join(str(day) for day in sorted(days))
        raise BookkeepingError(f"These cards were bought on different days ({listed}). A lot is one purchase.")
    return _move_all(session, user, LotChangeKind.JOIN, lot, into)


def undo_change(session: Session, user: User | None, change_id: int) -> None:
    require(user, "undo a change to a lot", Permission.BULK_CHANGE)
    changes = lot_changes(session)
    change = next((each for each in changes if each.id == change_id), None)
    if change is None:
        raise NotFound("That change does not exist, or it is already undone.")
    if DELETED_NAME in change.from_lot or DELETED_NAME in change.to_lot:
        raise BookkeepingError("This lot had the name of a person who was deleted, so it can't be undone.")
    old, new = name_key(change.from_lot), name_key(change.to_lot)
    if any(each.id > change.id and {name_key(each.from_lot), name_key(each.to_lot)} & {old, new} for each in changes):
        raise BookkeepingError("One of these lots was split, joined or renamed again since. Undo that first.")
    if change.kind != LotChangeKind.SPLIT and old != new and _exists(session, change.from_lot):
        raise BookkeepingError(f'There is a lot called "{change.from_lot}" again. Rename that one first.')
    details = json.loads(change.details)
    if _marked(session, (old, new)) != details["after"]:
        raise BookkeepingError("What one of these lots has in low-value cards was changed since. Set it back first.")
    for key, marked in details["before"].items():
        _mark(session, key, marked)
    moved = [session.get(Card, card_id) for card_id in details["card_ids"]]
    moved += [session.get(LowValueMove, move_id) for move_id in details["move_ids"]]
    for row in moved:
        if row is not None and name_key(row.lot) == new:  # otherwise somebody moved it on, or it is gone
            row.lot = change.from_lot
    session.delete(change)
    session.flush()
    if any(share.cost_cents < 0 or (share.cards or 0) < 0 for share in lot_shares.lot_shares(session).values()):
        raise BookkeepingError("Low-value cards of one of these lots were logged or sold since. Undo that first.")
    audit.log(session, user, "lot.undo", "lot", "", _words(change))


def _move_all(session: Session, user: User | None, kind: LotChangeKind, lot: str, into: str) -> LotChange:
    if not _exists(session, lot):
        raise BookkeepingError(f'There is no lot called "{lot}".')
    old, new = name_key(lot), name_key(into)
    before = _marked(session, (old, new))
    cards = _cards_of(session, lot)
    moves = [
        move
        for move in session.scalars(select(LowValueMove).where(LowValueMove.lot != "").order_by(LowValueMove.id))
        if name_key(move.lot) == old
    ]
    for row in [*cards, *moves]:
        row.lot = into
    rows = [marked for marked in before.values() if marked is not None]
    if rows:
        counts = [cards for _lot, _cost, cards in rows]
        _mark(session, old, None)
        _mark(session, new, [into, sum(cost for _lot, cost, _cards in rows), None if None in counts else sum(counts)])
    return _save(session, user, kind, lot, into, cards, moves, before)


def _save(
    session: Session,
    user: User | None,
    kind: LotChangeKind,
    lot: str,
    other: str,
    cards: list[Card],
    moves: list[LowValueMove],
    before: dict[str, Marked],
    **more: int,
) -> LotChange:
    session.flush()
    details = {
        "card_ids": [card.id for card in cards],
        "move_ids": [move.id for move in moves],
        "before": before,
        "after": _marked(session, tuple(before)),
        **more,
    }
    change = LotChange(kind=kind, from_lot=lot, to_lot=other, details=json.dumps(details))
    session.add(change)
    session.flush()
    audit.log(session, user, f"lot.{kind.value}", "lot", other, _words(change))
    return change


def _words(change: LotChange) -> str:
    joined_by = {LotChangeKind.SPLIT: "split into", LotChangeKind.JOIN: "joined with", LotChangeKind.RENAME: "now"}
    return f"{change.from_lot}, {joined_by[change.kind]} {change.to_lot}"


def _new_name(session: Session, name: str, renaming: str = "") -> str:
    name = " ".join(name.split())
    if not name:
        raise BookkeepingError("Give the lot a name.")
    if name_key(name) != name_key(renaming) and _exists(session, name):
        raise BookkeepingError(f'There is a lot called "{name}" already. Choose another name, or join the two.')
    return name


def _exists(session: Session, lot: str) -> bool:
    share = lot_shares.lot_shares(session).get(name_key(lot))
    return bool(share and share.cost_cents) or bool(_cards_of(session, lot))


def _cards_of(session: Session, lot: str) -> list[Card]:
    cards = session.scalars(select(Card).where(Card.lot != "").order_by(Card.id))
    return [card for card in cards if name_key(card.lot) == name_key(lot)]


def _marked(session: Session, keys: Sequence[str]) -> dict[str, Marked]:
    rows = session.scalars(select(LowValueLotShare).where(LowValueLotShare.lot_key.in_(keys)))
    found = {row.lot_key: [row.lot, row.cost_cents, row.cards] for row in rows}
    return {key: found.get(key) for key in keys}


def _mark(session: Session, key: str, marked: Marked) -> None:
    row = session.scalars(select(LowValueLotShare).where(LowValueLotShare.lot_key == key)).first()
    if marked is None:
        if row is not None:
            session.delete(row)
    else:
        if row is None:
            row = LowValueLotShare(lot_key=key)
            session.add(row)
        row.lot, row.cost_cents, row.cards = marked
    session.flush()
