"""Whatnot shows and after-show results (flowchart B3 A).

Before a show, cards are picked with a listed price. After it, each card is Sold, No bids or Cancelled:
* sold: the card is Sold on Whatnot and waits for the Whatnot payout, which books the sale and its cost (B3 B);
* no bids: shown once more; from the third showing it lives in the bundle box (never sent to eBay). The business can
  change how many showings, and the box's name, or leave it out (``bundle_box``);
* cancelled: nothing changes.
No money moves for these cards, so nothing is booked: the payout is the money.

During the stream each card is marked as it goes (``mark_card``), so every screen shows the same place. A mark is only
a note: ``record_results`` is what changes cards.

Low-value cards sold by count are in services/whatnot_pile_sales.py; a show can be of those alone.

A show can also plan low-value cards as giveaways, by count. The results say how many really went out, and that books
their cost as advertising (services/low_value_cards.py).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import (
    BusinessChoice,
    Card,
    CardStatus,
    Channel,
    LowValueMove,
    Sale,
    SaleItem,
    ShowResult,
    ShowStatus,
    User,
    WhatnotShow,
    WhatnotShowCard,
    utcnow,
)
from ..money import split_proportional
from ..permissions import Permission, require
from . import below_lowest, business_choices, ebay_ending, low_value_cards
from .cards import back_with_us, card_leaving, end_lowest_price_requests, load_card, load_sellable_card

BUNDLE_BOX_CHOICE = "bundle_box"
# The box's name, and after how many showings with no bids a card goes into it. 0 showings: no card does.
STARTING_BUNDLE_BOX = {"name": "Bundle box", "after_showings": 3}
MOST_SHOWINGS = 20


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


def bundle_box(session: Session) -> dict:
    """``name`` and ``after_showings``, as the business set them or as CARDLOT starts."""
    row = session.get(BusinessChoice, BUNDLE_BOX_CHOICE)
    return dict(row.value if row else STARTING_BUNDLE_BOX)


def save_bundle_box(session: Session, user: User | None, name: str, after_showings: int) -> dict:
    """A new name is the same box renamed, so every card whose location is the old name moves to the new one."""
    require(user, "change the bundle box", Permission.BUSINESS)
    name = " ".join(name.split())
    if not name:
        raise BookkeepingError("Give the box a name.")
    if not 0 <= after_showings <= MOST_SHOWINGS:
        raise BookkeepingError(f"Pick 0 to {MOST_SHOWINGS} showings.")
    old_name = bundle_box(session)["name"]
    said = f"Whatnot bundle box: {name}, after {after_showings} showings with no bids"
    if name != old_name:
        # Cards already somewhere else by the new name could never be told apart from the box's again.
        elsewhere = select(Card.id).where(func.lower(Card.location) == name.lower(), Card.location != old_name)
        if session.scalar(elsewhere.limit(1)) is not None:
            raise BookkeepingError(f"Some cards are already in a place called {name}. Pick another name.")
        moved = session.execute(update(Card).where(Card.location == old_name).values(location=name)).rowcount
        said += f" (renamed from {old_name}, {moved} cards moved with it)"
    box = {"name": name, "after_showings": after_showings}
    business_choices.save(session, user, BUNDLE_BOX_CHOICE, box, said)
    return box


def create_show(
    session: Session, user: User | None, name: str, show_date: date, cards: list[PickedCard], giveaway_cards: int = 0
) -> WhatnotShow:
    require(user, "plan Whatnot shows", Permission.SELL)
    if not name.strip():
        raise BookkeepingError("Give the show a name.")
    if len({picked.card_id for picked in cards}) != len(cards):
        raise BookkeepingError("A card is picked twice.")
    if giveaway_cards < 0:
        raise BookkeepingError("The number of giveaway cards cannot be negative.")
    in_pool = low_value_cards.pool(session).cards
    if not cards and not in_pool:
        raise BookkeepingError("Pick at least one card for the show.")
    if giveaway_cards > in_pool:
        raise BookkeepingError(f"Only {in_pool:,} low-value cards are left to give away.")
    show = WhatnotShow(name=name.strip(), show_date=show_date, giveaway_cards=giveaway_cards)
    for position, picked in enumerate(cards):
        card = load_sellable_card(session, picked.card_id)
        if card.group_count > 1:
            raise BookkeepingError(f"{card.serial} is a group of {card.group_count} cards. Pick single cards.")
        if picked.listed_cents < 0:
            raise BookkeepingError(f"{card.serial}: the listed price cannot be negative.")
        card_leaving(session, [card], Channel.WHATNOT)  # eBay could sell it in the middle of the stream
        show.cards.append(WhatnotShowCard(card_id=card.id, listed_cents=picked.listed_cents, position=position))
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
        raise NotFound("This Whatnot show isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return show


def booked_card_ids(session: Session, show: WhatnotShow) -> set[int]:
    """The cards sold in this show whose sale is in the books, which the Whatnot payout does. The others still wait."""
    sold = [row.card_id for row in show.cards if row.result == ShowResult.SOLD]
    booked = (
        select(SaleItem.card_id)
        .join(Sale)
        .where(SaleItem.card_id.in_(sold), Sale.channel == Channel.WHATNOT, Sale.sale_date >= show.show_date)
    )
    return set(session.scalars(booked))


def mark_card(
    session: Session,
    user: User | None,
    show: WhatnotShow,
    card_id: int,
    mark: ShowResult | None,
    sold_cents: int | None = None,
    with_card_id: int | None = None,
) -> None:
    """Note what happened to a card during the stream, or take the note back (None). ``with_card_id`` is the second
    card of a 2-for-1: ``sold_cents`` is then the price of both. Changing one card of a 2-for-1 frees the other."""
    require_open(user, show)
    row = _row(show, card_id)
    if card_id in _sold_by_count(session, show):
        raise BookkeepingError("These cards were sold from the pile. Take that sale back instead.")
    freed = [each for each in show.cards if row.mark_bundle is not None and each.mark_bundle == row.mark_bundle]
    for each in freed:
        each.mark = each.mark_cents = each.mark_bundle = each.marked_at = None
    if mark != ShowResult.SOLD:
        row.mark, row.mark_cents, row.marked_at = mark, None, utcnow() if mark else None
        return
    if sold_cents is None or sold_cents <= 0:
        raise BookkeepingError(f"{row.card.serial} is sold: enter its price.")
    if row.card.ebay_order_id:
        raise BookkeepingError(f"{row.card.serial} already sold on eBay. Don't sell it on the stream.")
    rows = [row]
    if with_card_id is not None:
        other = _row(show, with_card_id)
        if other is row or other.mark is not None:
            raise BookkeepingError("Pick another card that isn't marked yet for the 2-for-1.")
        if other.card.ebay_order_id:
            raise BookkeepingError(f"{other.card.serial} already sold on eBay. Don't sell it on the stream.")
        rows.append(other)
        row.mark_bundle = other.mark_bundle = max((each.mark_bundle or 0 for each in show.cards), default=0) + 1
    shares = split_proportional(sold_cents, [each.listed_cents for each in rows])
    now = utcnow()
    for each, share in zip(rows, shares, strict=True):
        each.mark, each.mark_cents, each.marked_at = mark, share, now


def _sold_by_count(session: Session, show: WhatnotShow) -> set[int]:
    return set(session.scalars(select(LowValueMove.card_id).where(LowValueMove.show_id == show.id)))


def reorder(session: Session, user: User | None, show: WhatnotShow, card_ids: list[int]) -> None:
    """The order the cards are shown in, before or during the stream."""
    require_open(user, show)
    if sorted(card_ids) != sorted(row.card_id for row in show.cards):
        raise BookkeepingError("The cards in this show have changed. Refresh and try again.")
    for row in show.cards:
        row.position = card_ids.index(row.card_id)
    session.flush()
    session.expire(show, ["cards"])


def count_giveaway(session: Session, user: User | None, show: WhatnotShow, change: int) -> None:
    """One more given away, or one less after a slip. The database adds, so two people tapping both count."""
    require_open(user, show)
    session.execute(
        update(WhatnotShow)
        .where(WhatnotShow.id == show.id, WhatnotShow.giveaways_given + change >= 0)
        .values(giveaways_given=WhatnotShow.giveaways_given + change)
    )
    session.expire(show, ["giveaways_given"])


def require_open(user: User | None, show: WhatnotShow) -> None:
    """Nothing in a show changes once its results are saved."""
    require(user, "run Whatnot shows", Permission.SELL)
    if show.status != ShowStatus.OPEN:
        raise BookkeepingError(f"The results for '{show.name}' are already saved.")


def _row(show: WhatnotShow, card_id: int) -> WhatnotShowCard:
    row = next((each for each in show.cards if each.card_id == card_id), None)
    if row is None:
        raise NotFound(f"Card {card_id} is not in this show.")
    return row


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
    require(user, "save Whatnot results", Permission.SELL)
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
        if result.result == ShowResult.SOLD:
            below_lowest.check_sale(session, user, load_card(session, result.card_id), result.sold_cents)
    if giveaway_cards is None and show.giveaway_cards:
        raise BookkeepingError("Say how many giveaway cards went out, 0 if none did.")
    box = bundle_box(session)
    for result in results:
        row = by_card[result.card_id]
        row.result, row.bundle = result.result, result.bundle
        row.sold_cents = result.sold_cents if result.result == ShowResult.SOLD else None
        _apply(session, row, box)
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


def _apply(session: Session, row: WhatnotShowCard, box: dict) -> None:
    card = row.card
    if row.result == ShowResult.SOLD:
        if card.status not in (CardStatus.HOLD, CardStatus.LISTED):
            raise BookkeepingError(f"{card.serial} is already {card.status.value}: it cannot be sold twice.")
        end_lowest_price_requests(session, card)
        card.status, card.sold_channel = CardStatus.SOLD, Channel.WHATNOT
        return
    if row.result == ShowResult.NO_BIDS:
        card.times_shown += 1
        if box["after_showings"] and card.times_shown >= box["after_showings"]:
            card.status, card.location = CardStatus.HOLD, box["name"]
            return  # never for sale on eBay again: a listing that is still up stays on the "Still live on eBay" list
    if card.status == CardStatus.LISTED:
        # Back from the show unsold. Its listing still stands, or was ended for the show and can be made again (#231).
        if ebay_ending.listing_is_over(session, card):
            card.status = CardStatus.HOLD
        else:
            back_with_us(session, [card])
