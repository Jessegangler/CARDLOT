"""Whatnot shows and after-show results (flowchart B3 A).

Before a show, cards are picked with a listed price. After it, each card is Sold, No bids or Cancelled:
* sold: the card is Sold on Whatnot and waits for the Whatnot payout, which books the sale and its cost (B3 B);
* no bids: shown once more; from the third showing it lives in the Bundle box (never sent to eBay);
* cancelled: nothing changes.
No money moves for these cards, so nothing is booked: the payout is the money.

A show can also plan low-value cards as giveaways, by count. The results say how many really went out, and that books
their cost as advertising (services/low_value_cards.py).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import CardStatus, Channel, ShowResult, ShowStatus, User, WhatnotShow, WhatnotShowCard
from . import low_value_cards
from .cards import load_card, load_sellable_card
from .ledger import require_writer

BUNDLE_BOX = "Bundle box"
SHOWINGS_BEFORE_BUNDLE_BOX = 3


@dataclass(frozen=True)
class PickedCard:
    card_id: int
    listed_cents: int


@dataclass(frozen=True)
class CardResult:
    card_id: int
    result: ShowResult
    sold_cents: int | None = None
    bundle: int | None = None


def create_show(
    session: Session, user: User | None, name: str, show_date: date, cards: list[PickedCard], giveaway_cards: int = 0
) -> WhatnotShow:
    require_writer(user, "plan Whatnot shows")
    if not name.strip():
        raise BookkeepingError("Give the show a name.")
    if not cards:
        raise BookkeepingError("Pick at least one card for the show.")
    if len({picked.card_id for picked in cards}) != len(cards):
        raise BookkeepingError("A card is picked twice.")
    if giveaway_cards < 0:
        raise BookkeepingError("The number of giveaway cards cannot be negative.")
    in_pool = low_value_cards.pool(session).cards
    if giveaway_cards > in_pool:
        raise BookkeepingError(f"Only {in_pool:,} low-value cards are left to give away.")
    show = WhatnotShow(name=name.strip(), show_date=show_date, giveaway_cards=giveaway_cards)
    for picked in cards:
        card = load_sellable_card(session, picked.card_id)
        if card.group_count > 1:
            raise BookkeepingError(f"{card.serial} is a group of {card.group_count} cards. Pick single cards.")
        if picked.listed_cents < 0:
            raise BookkeepingError(f"{card.serial}: the listed price cannot be negative.")
        show.cards.append(WhatnotShowCard(card_id=card.id, listed_cents=picked.listed_cents))
    session.add(show)
    session.flush()
    audit.log(session, user, "whatnot.show_created", "whatnot_show", show.id, f"{show.name}, {len(cards)} cards")
    return show


def shows(session: Session, status: ShowStatus | None = None) -> list[WhatnotShow]:
    query = select(WhatnotShow).order_by(WhatnotShow.show_date.desc(), WhatnotShow.id.desc())
    if status is not None:
        query = query.where(WhatnotShow.status == status)
    return list(session.scalars(query))


def load_show(session: Session, show_id: int) -> WhatnotShow:
    show = session.get(WhatnotShow, show_id)
    if show is None:
        raise NotFound(f"Whatnot show {show_id} does not exist.")
    return show


def record_results(
    session: Session,
    user: User | None,
    show: WhatnotShow,
    results: list[CardResult],
    giveaway_cards: int | None = None,
    post_now: bool = False,
) -> WhatnotShow:
    """Every card in the show gets exactly one result; then the show is done. All or nothing.

    ``giveaway_cards`` is how many low-value cards were really given away, which may differ from the plan.
    ``post_now`` posts their entry at once (approver only)."""
    require_writer(user, "save Whatnot results")
    if show.status != ShowStatus.OPEN:
        raise BookkeepingError(f"The results for '{show.name}' are already saved.")
    by_card = {row.card_id: row for row in show.cards}
    given = [result.card_id for result in results]
    if sorted(given) != sorted(by_card):
        raise BookkeepingError("Give exactly one result for every card in the show, and none for other cards.")
    for result in results:
        if result.result == ShowResult.SOLD and (result.sold_cents is None or result.sold_cents < 0):
            card = load_card(session, result.card_id)
            raise BookkeepingError(f"{card.serial} is sold: enter its price.")
    if giveaway_cards is None and show.giveaway_cards:
        raise BookkeepingError("Say how many giveaway cards went out, 0 if none did.")
    for result in results:
        row = by_card[result.card_id]
        row.result, row.bundle = result.result, result.bundle
        row.sold_cents = result.sold_cents if result.result == ShowResult.SOLD else None
        _apply(row)
    if giveaway_cards:
        low_value_cards.give_away(
            session,
            user,
            move_date=show.show_date,
            cards=giveaway_cards,
            note=show.name,
            show_id=show.id,
            post_now=post_now,
        )
    show.status = ShowStatus.DONE
    audit.log(session, user, "whatnot.results_saved", "whatnot_show", show.id, show.name)
    return show


def _apply(row: WhatnotShowCard) -> None:
    card = row.card
    if row.result == ShowResult.SOLD:
        if card.status not in (CardStatus.HOLD, CardStatus.LISTED):
            raise BookkeepingError(f"{card.serial} is already {card.status.value}: it cannot be sold twice.")
        card.status, card.sold_channel = CardStatus.SOLD, Channel.WHATNOT
    elif row.result == ShowResult.NO_BIDS:
        card.times_shown += 1
        if card.times_shown >= SHOWINGS_BEFORE_BUNDLE_BOX:
            card.status, card.location = CardStatus.HOLD, BUNDLE_BOX
