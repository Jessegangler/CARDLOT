"""The Whatnot show still being planned (#262): saved on the server as it is made, so any partner can carry on with
it on another computer. A plan is not a show: it never counts as an open show and changes no card."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import ChangedMeanwhile
from ..models import Card, CardStatus, User, WhatnotShowPlan, utcnow
from ..permissions import Permission, require

MAX_CARDS = 500
PICKABLE = (CardStatus.HOLD, CardStatus.LISTED)


@dataclass(frozen=True)
class PlannedCard:
    card_id: int
    listed: str  # as typed
    serial: str
    description: str
    gone: str  # "" while the card can still go in the show, else its status now, such as "Sold"


@dataclass(frozen=True)
class NewPlan:
    name: str
    show_date: str
    giveaway_cards: int
    cards: list[tuple[int, str]]  # (card id, price as typed)


@dataclass(frozen=True)
class Plan:
    name: str
    show_date: str
    giveaway_cards: int
    cards: list[PlannedCard]
    version: int
    updated_at: str
    updated_by: str


def current_plan(session: Session) -> Plan | None:
    row = _row(session)
    return _plan(session, row) if row else None


def save_plan(session: Session, user: User, new: NewPlan, version: int | None) -> Plan:
    """``version`` is the one the screen last had, or None for a new plan. If someone saved in between, nothing is
    saved and ChangedMeanwhile says so."""
    require(user, "plan a Whatnot show", Permission.SELL)
    row = _row(session)
    _require_unchanged(row, version)
    if row is None:
        row = WhatnotShowPlan(version=0)
        session.add(row)
    picked = list(dict.fromkeys(card_id for card_id, _ in new.cards))[:MAX_CARDS]
    listed = dict(new.cards)
    row.name = new.name.strip()[:120]
    row.show_date = new.show_date.strip()[:10]
    row.giveaway_cards = max(0, new.giveaway_cards)
    row.cards = [{"card_id": card_id, "listed": listed[card_id].strip()[:20]} for card_id in picked]
    row.version += 1
    row.updated_at, row.updated_by_id = utcnow(), user.id
    session.flush()
    if row.version == 1:
        audit.log(session, user, "whatnot.plan", "whatnot_plan", row.id, f"Started planning {row.name or 'a show'}")
    return _plan(session, row)


def drop_plan(session: Session, user: User, version: int) -> None:
    """When the show is saved, or the plan thrown away."""
    require(user, "plan a Whatnot show", Permission.SELL)
    row = _row(session)
    if row is None:
        return
    _require_unchanged(row, version)
    audit.log(session, user, "whatnot.plan_drop", "whatnot_plan", row.id, row.name or "a show")
    session.delete(row)
    session.flush()


def _require_unchanged(row: WhatnotShowPlan | None, version: int | None) -> None:
    if (row.version if row else None) != version:
        raise ChangedMeanwhile(
            "Someone else changed the Whatnot plan while you had it open. Nothing was saved: load it again to see "
            "their changes, then make yours."
        )


def _row(session: Session) -> WhatnotShowPlan | None:
    return session.scalars(select(WhatnotShowPlan).order_by(WhatnotShowPlan.id)).first()


def _plan(session: Session, row: WhatnotShowPlan) -> Plan:
    ids = [entry["card_id"] for entry in row.cards]
    cards = {card.id: card for card in session.scalars(select(Card).where(Card.id.in_(ids)))} if ids else {}
    planned = []
    for entry in row.cards:
        card = cards.get(entry["card_id"])
        if card is None:
            planned.append(PlannedCard(entry["card_id"], entry["listed"], "", "", "Deleted"))
            continue
        gone = "" if card.status in PICKABLE else card.status.value
        if card.ebay_order_id and not gone:
            gone = "Sold on eBay"
        planned.append(PlannedCard(card.id, entry["listed"], card.serial, card.description, gone))
    who = session.get(User, row.updated_by_id) if row.updated_by_id else None
    return Plan(
        name=row.name,
        show_date=row.show_date,
        giveaway_cards=row.giveaway_cards,
        cards=planned,
        version=row.version,
        updated_at=row.updated_at.isoformat(),
        updated_by=(who.display_name or who.username) if who else "",
    )
