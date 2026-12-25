"""What a sale books for a card on consignment (#294), used by every way of selling, refunding and undoing.

Someone else's card is never our sale: its owner's part is money we owe (2240) and only our fee is income (4010). It
has no cost, so 1290 and 5000 stay out of it. The deals and settling up are in consignments.py.
"""

from __future__ import annotations

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    Card,
    CardStatus,
    Consignment,
    ConsignmentCard,
    ConsignmentDirection,
    JournalEntry,
    Sale,
    SaleItem,
    SalePileItem,
)
from ..money import split_proportional
from . import accounts as acct
from .chart import add_recommended_accounts
from .ledger import LineInput

BASIS_POINTS = 10_000
# Xero's chart lacks these, so they are added the first time a consigned card needs them.
ADDED_WHEN_NEEDED = frozenset({acct.OWED_TO_CONSIGNORS, acct.CONSIGNMENT_FEES_EARNED})


def fee_cents(deal: Consignment, price_cents: int, cards: int = 1) -> int:
    """What the one who sells keeps, never more than the price."""
    if deal.fee_per_card_cents is not None:
        return min(deal.fee_per_card_cents * cards, price_cents)
    share = Decimal(price_cents) * (deal.fee_basis_points or 0) / BASIS_POINTS
    return int(share.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def account_id(session: Session, code: str) -> int:
    if code in ADDED_WHEN_NEEDED and acct.find_account_id(session, code) is None:
        add_recommended_accounts(session, only=frozenset({code}))
    return acct.account_id(session, code)


def is_theirs(item: SaleItem | SalePileItem) -> bool:
    if isinstance(item, SalePileItem):
        return item.consignment_id is not None
    return item.card.is_someone_elses


def share_pile_price(item: SalePileItem, deal: Consignment | None) -> None:
    """The same as ``share_price``, for cards sold by count from a pile. Without a deal they are ours."""
    if deal is None:
        return
    item.consignment_id = deal.id
    item.owner_share_cents = item.owner_cents = item.price_cents - fee_cents(deal, item.price_cents, item.count)


def share_price(item: SaleItem) -> None:
    """Fix the owner's part when their card sells. Changing the deal later doesn't change it. Does nothing for ours."""
    if not item.card.is_someone_elses:
        return
    deal = item.card.consignment
    item.consignment_id = deal.id
    item.owner_share_cents = item.owner_cents = item.price_cents - fee_cents(deal, item.price_cents)


def price_split(session: Session, item: SaleItem | SalePileItem) -> list[tuple[str, int]]:
    """The account codes the price of a sold card belongs to, and how much of it each gets."""
    if not is_theirs(item):
        return [(acct.SALE_OF_GOODS, item.price_cents)]
    for code in ADDED_WHEN_NEEDED:
        account_id(session, code)
    return [
        (acct.OWED_TO_CONSIGNORS, item.owner_share_cents),
        (acct.CONSIGNMENT_FEES_EARNED, item.price_cents - item.owner_share_cents),
    ]


def price_parts(session: Session, item: SaleItem | SalePileItem) -> list[tuple[int, int]]:
    return [(account_id(session, code), cents) for code, cents in price_split(session, item)]


def take_back(session: Session, item: SaleItem | SalePileItem, refund_cents: int) -> list[tuple[int, int]]:
    """Where a refund comes from. The owner and our fee each give back their share of it."""
    if not is_theirs(item):
        return [(acct.account_id(session, acct.SALE_OF_GOODS), refund_cents)]
    # The difference of two running totals, so that several refunds never round past the owner's part.
    from_owner = _owner_part(item, item.refunded_cents + refund_cents) - _owner_part(item, item.refunded_cents)
    item.owner_cents -= from_owner
    return [
        (account_id(session, acct.OWED_TO_CONSIGNORS), from_owner),
        (account_id(session, acct.CONSIGNMENT_FEES_EARNED), refund_cents - from_owner),
    ]


def _owner_part(item: SaleItem | SalePileItem, refunded_cents: int) -> int:
    part, _kept = split_proportional(item.owner_share_cents, [refunded_cents, item.price_cents - refunded_cents])
    return part


def owner_still_gets_lines(session: Session, item: SaleItem) -> list[LineInput]:
    """The buyer has their money back but the card is gone. Its owner gave it to us to sell, so we owe them their part
    all the same, and it is our loss."""
    missing = item.owner_share_cents - item.owner_cents
    if not missing:
        return []
    item.owner_cents = item.owner_share_cents
    words = f"Owed for a card that did not come back: {item.card.description}"
    return [
        LineInput(acct.account_id(session, acct.COST_OF_GOODS_SOLD), debit_cents=missing, description=words),
        LineInput(account_id(session, acct.OWED_TO_CONSIGNORS), credit_cents=missing, description=words),
    ]


def pile_refund_lines(session: Session, item: SalePileItem) -> list[LineInput]:
    """The same for cards sold by count, after a refund and the cards that came back are on the item. Once the buyer has
    all their money back, we still owe the owner their part of the cards that aren't back. When those come back later,
    that ends too."""
    if not is_theirs(item) or item.refunded_cents < item.price_cents:
        return []
    owed = item.owner_share_cents * (item.count - item.returned) // item.count
    more, item.owner_cents = owed - item.owner_cents, owed
    words = f"Owed for cards that did not come back: {item.description}"[:255]
    cost_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
    owed_id = account_id(session, acct.OWED_TO_CONSIGNORS)
    return [
        LineInput(cost_id, debit_cents=max(more, 0), credit_cents=max(-more, 0), description=words),
        LineInput(owed_id, debit_cents=max(-more, 0), credit_cents=max(more, 0), description=words),
    ]


def is_in_order(session: Session, order_number: str) -> bool:
    """An order with a card of someone else in it."""
    if not order_number:
        return False
    of_order = [
        select(item.id).join(Sale, Sale.id == item.sale_id).where(Sale.order_number == order_number)
        for item in (SaleItem, SalePileItem)
    ]
    cards, piles = of_order
    theirs = (cards.where(SaleItem.owner_share_cents > 0), piles.where(SalePileItem.owner_share_cents > 0))
    return any(session.scalars(query).first() is not None for query in theirs)


def held_refund_lines(session: Session, item: SaleItem | SalePileItem, refund_cents: int) -> list[LineInput]:
    """eBay's refund on an order with a card of someone else waited in 9000 (ebay_payouts._price_parts). Now that we
    know which cards it was about, take ``refund_cents`` out of there. Call before the item is marked refunded."""
    if not is_in_order(session, session.get(Sale, item.sale_id).order_number):
        return []
    is_pile = isinstance(item, SalePileItem)
    words = f"eBay refund: {item.description if is_pile else item.card.description}"[:255]
    card_id = None if is_pile else item.card_id
    lines = [
        LineInput(account, debit_cents=cents, description=words, card_id=card_id)
        for account, cents in take_back(session, item, refund_cents)
    ]
    return [*lines, LineInput(acct.account_id(session, acct.CLEARING), credit_cents=refund_cents, description=words)]


def sale_undone(item: SaleItem) -> None:
    """The sale never happened: its owner is owed nothing for it, and our card is with the seller again."""
    item.owner_cents = 0
    deal = item.consignment_id and item.card.consignment
    if deal and deal.direction == ConsignmentDirection.OUT and item.card.status == CardStatus.HOLD:
        item.card.status = CardStatus.WITH_SELLER


def leave(session: Session, card: Card, day: date) -> None:
    """Our card is not with its seller any more. Does nothing for a card that wasn't."""
    if card.consignment is None or card.is_someone_elses:
        return
    open_row(session, card).ended_date = day
    card.consignment = card.lowest_price_cents = None


def open_row(session: Session, card: Card) -> ConsignmentCard:
    """The card's place in the consignment it is in now."""
    return session.scalars(
        select(ConsignmentCard).where(
            ConsignmentCard.card_id == card.id,
            ConsignmentCard.consignment_id == card.consignment_id,
            ConsignmentCard.ended_date.is_(None),
        )
    ).one()


def undo_lost(session: Session, entry: JournalEntry) -> None:
    """The entry that said we lost someone's card is undone: we have the card again."""
    for row in session.scalars(select(ConsignmentCard).where(ConsignmentCard.lost_entry_id == entry.id)):
        row.ended_date = row.lost_entry_id = None
        row.lost_owed_cents = 0
        row.card.status = CardStatus.HOLD
