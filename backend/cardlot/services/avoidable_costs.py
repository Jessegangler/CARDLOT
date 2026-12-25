"""Money we could have kept, for Performance > Fees and expenses: cards that were lost, and sales whose fees and
postage took most of the price. Reads only; nothing here is booked."""

from __future__ import annotations

import enum
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus
from .completed_sales import completed_sales

# Fees and postage above this share of the price are listed. Ordinary fees are far below it.
HIGH_FEES_PERCENT = 50


class CostKind(enum.StrEnum):
    LOST_CARD = "lost_card"
    HIGH_FEES = "high_fees"


@dataclass(frozen=True)
class AvoidableCost:
    kind: CostKind
    card_id: int
    description: str
    on: date | None  # the day it sold; None when that is not recorded
    amount_cents: int  # what the lost card cost us, or the fees and postage on the sale
    price_cents: int | None  # what it sold for; None for a lost card
    note: str  # what the card says about it, such as "lost in mail"


def avoidable_costs(session: Session) -> list[AvoidableCost]:
    """Every one on record, newest first and those without a date last."""
    costs = _lost_cards(session) + _high_fee_sales(session)
    return sorted(costs, key=lambda cost: (cost.on or date.min, cost.amount_cents), reverse=True)


def _lost_cards(session: Session) -> list[AvoidableCost]:
    return [
        AvoidableCost(
            kind=CostKind.LOST_CARD,
            card_id=card.id,
            description=card.description,
            on=card.sheet_sold_date,
            amount_cents=card.cost_cents + (card.purchase_fees_cents or 0),
            price_cents=None,
            note=card.notes,
        )
        for card in session.scalars(select(Card).where(Card.status == CardStatus.LOST))
    ]


def _high_fee_sales(session: Session) -> list[AvoidableCost]:
    return [
        AvoidableCost(
            kind=CostKind.HIGH_FEES,
            card_id=sale.card_id,
            description=sale.description,
            on=sale.sold_date,
            amount_cents=sale.price_cents - sale.net_cents,
            price_cents=sale.price_cents,
            note="",
        )
        for sale in completed_sales(session, date.min, date.max)
        if sale.fees_known and 100 * (sale.price_cents - sale.net_cents) > HIGH_FEES_PERCENT * sale.price_cents
    ]
