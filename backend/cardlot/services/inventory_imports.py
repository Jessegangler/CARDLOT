"""Bringing in anyone's spreadsheet of cards, and undoing it (#433).

The file is read again when it is saved, with the same choices as the preview, and is saved only when it still gives
the totals the person said yes to. All of it goes in, or nothing. It books nothing: the starting balance is #432.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, joinedload

from .. import audit
from ..db import start_transaction
from ..errors import BookkeepingError, ImportRefused, NotFound
from ..imports.any_sheet import preview as reader
from ..imports.any_sheet.drafts import CardDraft, fill_in_from_title
from ..imports.any_sheet.fields import FIELD_BY_KEY
from ..models import Card, CardStatus, InventoryImport, User, as_utc, utcnow
from ..money import Cents, dollars
from ..us_time import EASTERN, local
from .card_names import name_key, use_spellings_in_use
from .card_traces import fingerprint_of_new, what_happened
from .cards import next_serials
from .ledger import require_approver

IMPORTS_SHOWN = 10
CARDS_NAMED = 5
LOTS_NAMED = 3
SALE_FIELDS = ("sheet_sold_date", "sheet_sold_price_cents", "sheet_sold_net_cents")


@dataclass(frozen=True)
class Choices:
    """What a person changed on the screen. Without a choice, the reader decides."""

    sheets: list[str] | None = None
    corrections: Mapping[str, Mapping[int, str | None]] = field(default_factory=dict)  # sheet -> column -> field
    day_first: bool | None = None
    leave_out: frozenset[tuple[str, int]] = frozenset()  # (sheet, row)


@dataclass(frozen=True)
class RecentImport:
    row: InventoryImport
    why_not: str  # why it can't be undone, or "" when it can


def read(session: Session, data: bytes, file_name: str, choices: Choices) -> reader.FilePreview:
    """The cards as they would be saved, except for what only their titles say. Saves nothing."""
    found = reader.read_file(data, file_name, choices.sheets, choices.corrections, choices.day_first)
    for sheet in found.sheets:
        result = sheet.result
        result.cards = [card for card in result.cards if (card.sheet, card.row) not in choices.leave_out]
        result.problems = [row for row in result.problems if (row.sheet, row.row) not in choices.leave_out]
    found.warnings.extend(_keep_lots_to_one_date(session, found.cards))
    found.warnings.extend(_hold_what_sellers_have(found.cards))
    return found


def total_cards(cards: Sequence[CardDraft]) -> int:
    return sum(card.cards for card in cards)


def total_cost_cents(cards: Sequence[CardDraft]) -> Cents:
    return sum(int(card.details["cost_cents"]) for card in cards)


def already_in(session: Session, data: bytes) -> str:
    """Why this same file can't come in again, or "". One whose cards were all taken out since can."""
    earlier = session.scalar(
        select(InventoryImport)
        .where(InventoryImport.file_hash == _hash(data), InventoryImport.undone_at.is_(None))
        .where(select(Card.id).where(Card.inventory_import_id == InventoryImport.id).exists())
        .limit(1)
    )
    if earlier is None:
        return ""
    day = local(EASTERN, as_utc(earlier.created_at))
    return (
        f"This file is already in: {earlier.file_name} came in on {day:%B} {day.day}, {day.year}, with "
        f"{_cards(earlier.cards)}. To bring it in again, undo that import first."
    )


def save(
    session: Session,
    user: User | None,
    data: bytes,
    file_name: str,
    choices: Choices,
    *,
    seen_cards: int,
    seen_cost_cents: Cents,
) -> InventoryImport:
    require_approver(user, "bring in an inventory")
    found = read(session, data, file_name, choices)
    drafts = found.cards
    if not drafts:
        raise ImportRefused("There are no cards left to bring in. Nothing was saved.")
    count, cost_cents = total_cards(drafts), total_cost_cents(drafts)
    if (count, cost_cents) != (seen_cards, seen_cost_cents):
        raise ImportRefused(
            f"The file now gives {_cards(count)} for {dollars(cost_cents)}, not the {_cards(seen_cards)} for "
            f"{dollars(seen_cost_cents)} you saw. Look at it once more. Nothing was saved."
        )
    cards = [_new_card(draft) for draft in drafts]
    use_spellings_in_use(session, cards)
    for card in cards:
        card.import_fingerprint = fingerprint_of_new(card)
    # From here no other save can take the same serials, or bring in the same file.
    start_transaction(session)
    if refused := already_in(session, data):
        raise ImportRefused(f"{refused} Nothing was saved.")
    problems = sum(len(sheet.result.problems) for sheet in found.sheets)
    made = InventoryImport(
        created_by=user,
        file_name=file_name[:255],
        file_hash=_hash(data),
        choices={
            "sheets": choices.sheets,
            "corrections": {sheet: dict(columns) for sheet, columns in choices.corrections.items()},
            "day_first": choices.day_first,
            "leave_out": sorted(map(list, choices.leave_out)),
        },
        cards=count,
        rows=len(cards),
        cost_cents=cost_cents,
        sold_cards=sum(draft.cards for draft in drafts if draft.is_sold),
        rows_left_out=len(choices.leave_out) + problems,
    )
    session.add(made)
    session.flush()
    for card, serial in zip(cards, next_serials(session, len(cards)), strict=True):
        card.serial, card.inventory_import_id = serial, made.id
    session.add_all(cards)
    session.flush()
    audit.log(session, user, "cards.spreadsheet", "inventory_import", made.id, _in_words(made))
    return made


def recent(session: Session) -> list[RecentImport]:
    newest = select(InventoryImport).options(joinedload(InventoryImport.created_by)).order_by(InventoryImport.id.desc())
    return [RecentImport(row, _why_not(session, row)) for row in session.scalars(newest.limit(IMPORTS_SHOWN))]


def undo(session: Session, user: User | None, import_id: int) -> InventoryImport:
    """Take its cards out again. Cards that are gone already are no reason to refuse."""
    require_approver(user, "undo an import")
    start_transaction(session)
    row = session.get(InventoryImport, import_id)
    if row is None:
        raise NotFound("That import does not exist.")
    if why_not := _why_not(session, row):
        raise BookkeepingError(why_not)
    session.execute(delete(Card).where(Card.inventory_import_id == row.id))
    row.undone_at, row.undone_by_id = utcnow(), user.id
    audit.log(session, user, "cards.spreadsheet_undo", "inventory_import", row.id, _in_words(row))
    return row


def _why_not(session: Session, row: InventoryImport) -> str:
    if row.undone_at is not None:
        return "This import is already undone."
    touched = what_happened(session, row.id)
    if not touched:
        return ""
    named = [f"{serial} ({what})" for serial, what in list(touched.items())[:CARDS_NAMED]]
    more = len(touched) - len(named)
    return (
        f"This import can't be undone, because its cards have been used since: {', '.join(named)}"
        f"{f' and {more:,} more' if more else ''}."
    )


def _in_words(row: InventoryImport) -> str:
    return f"{row.file_name}, {_cards(row.cards)}, {dollars(row.cost_cents)}"


def _cards(count: int) -> str:
    return f"{count:,} card{'' if count == 1 else 's'}"


def _hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _new_card(draft: CardDraft) -> Card:
    """Its sale is stored as the inventory sheet's importer does (services/go_live.py): only on a sold card."""
    fill_in_from_title(draft)
    details, extras = dict(draft.details), dict(draft.extras)
    if not draft.is_sold:
        for key in SALE_FIELDS:
            value = details.pop(key, None)
            if value is not None:
                _keep(extras, FIELD_BY_KEY[key].label, dollars(value) if key.endswith("_cents") else str(value))
    # No place on a card yet.
    _keep(extras, FIELD_BY_KEY["own_number"].label, draft.own_number)
    _keep(extras, FIELD_BY_KEY["bought_from"].label, draft.bought_from)
    return Card(**details, extra_fields=extras or None)


def _keep(extras: dict[str, str], heading: str, words: str) -> None:
    if not words:
        return
    name, number = heading, 2
    while name in extras:  # a column of theirs with the same heading
        name, number = f"{heading} ({number})", number + 1
    extras[name] = words


def _hold_what_sellers_have(cards: Sequence[CardDraft]) -> list[str]:
    """A card with a seller needs a consignment, with who has it and for what fee. Without one it could not be sold,
    so it comes in on hold and is handed over here. Their own words stay on it as an extra field."""
    away = [card for card in cards if card.details["status"] == CardStatus.WITH_SELLER]
    for card in away:
        card.details["status"] = CardStatus.HOLD
    if not away:
        return []
    return [
        f"With someone who sells for you: {_cards(total_cards(away))}. They come in on hold. Hand them over under "
        "Inventory, Consignment."
    ]


def _keep_lots_to_one_date(session: Session, cards: Sequence[CardDraft]) -> list[str]:
    """A lot is one purchase, so it never mixes purchase dates (services/lots.py). When theirs does, every date gets its
    own lot with the date behind the name. Cards without a date keep the plain name."""
    dates: dict[str, set[date]] = defaultdict(set)
    dated = select(Card.lot, Card.purchase_date).where(Card.lot != "", Card.purchase_date.is_not(None)).distinct()
    for lot, day in session.execute(dated):
        dates[name_key(lot)].add(day)
    by_lot: dict[str, list[CardDraft]] = defaultdict(list)
    for card in cards:
        if card.details.get("lot") and card.details.get("purchase_date"):
            by_lot[name_key(str(card.details["lot"]))].append(card)
    split = []
    for key, drafts in by_lot.items():
        if len(dates[key] | {draft.details["purchase_date"] for draft in drafts}) == 1:
            continue
        split.append(str(drafts[0].details["lot"]))
        for draft in drafts:
            _put_date_behind_lot(draft)
    if not split:
        return []
    named = ", ".join(f'"{lot}"' for lot in split[:LOTS_NAMED])
    more = f" and {len(split) - LOTS_NAMED:,} more" if len(split) > LOTS_NAMED else ""
    example = by_lot[name_key(split[0])][0].details["lot"]
    return [
        f"Some lots have cards bought on different dates: {named}{more}. In CARDLOT a lot is one purchase, so each "
        f'date gets its own lot, such as "{example}". If the column isn\'t about purchases, keep it as an extra field.'
    ]


def _put_date_behind_lot(draft: CardDraft) -> None:
    lot, day = str(draft.details["lot"]), draft.details["purchase_date"]
    behind = f" ({day:%b} {day.day}, {day.year})"
    room = Card.lot.type.length - len(behind)
    if len(lot) > room:
        _keep(draft.extras, FIELD_BY_KEY["lot"].label, lot)
    draft.details["lot"] = lot[:room] + behind
