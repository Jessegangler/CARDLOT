"""When a sale goes wrong: cancels, refunds, returns, disputes and write-offs (flowchart B5).

These functions handle direct and in-person sales, where the money moved through our own accounts.
eBay and Whatnot refunds and holds arrive inside their payouts (B2, B3) and are booked by the import.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import CardStatus, Channel, EntrySource, JournalEntry, Sale, SaleItem, SaleItemOutcome, User
from ..money import split_proportional
from . import accounts as acct
from . import consigned_sales
from .booking import book
from .cards import card_leaving, load_card, put_back, take_one_sold
from .ledger import LineInput, require_writer
from .lost_cards import track_claim

OWN_SALE_CHANNELS = {Channel.DIRECT, Channel.IN_PERSON}

UNDO_CONSIGNMENT_SALE = (
    "A seller sold this one for us. Undo its entry in Bookkeeping instead: the card is then with them."
)

# B5 C: the fee account per way of being paid. Zelle, bank and cash charge no fee.
FEE_ACCOUNT_BY_PAYMENT_METHOD = {
    acct.PaymentMethod.PAYPAL: acct.PAYPAL_FEES,
    acct.PaymentMethod.VENMO: acct.MERCHANT_FEES,
}


@dataclass(frozen=True)
class ItemRefund:
    sale_item_id: int
    amount_cents: int


def cancel_sale(
    session: Session, user: User | None, *, sale_id: int, entry_date: date, post_now: bool = False
) -> JournalEntry:
    """B5 B, cancelled before shipping: give back what is left of the price, shipping and tax after earlier refunds;
    cost back to 1290; cards to Hold."""
    require_writer(user, "cancel sales")
    sale = _load_own_sale(session, sale_id)
    items = [item for item in sale.items if item.outcome == SaleItemOutcome.SOLD]
    if not items:
        raise BookkeepingError(f"Sale {sale.id} has nothing left to cancel.")
    lines = _give_back(
        session,
        sale,
        [ItemRefund(item.id, item.price_cents - item.refunded_cents) for item in items],
        sale.shipping_cents - sale.shipping_refunded_cents,
    )
    for item in items:
        lines += _cost_back_lines(session, item)
        item.outcome = SaleItemOutcome.CANCELLED
    return _book_problem(session, user, sale, entry_date, f"Cancel sale {sale.id}", lines, post_now)


def refund_sale(
    session: Session,
    user: User | None,
    *,
    sale_id: int,
    entry_date: date,
    refunds: list[ItemRefund],
    shipping_refund_cents: int = 0,
    card_coming_back: bool = True,
    fee_returned_cents: int = 0,
    dispute_fee_cents: int = 0,
    post_now: bool = False,
) -> JournalEntry:
    """B5 B: refund, return, lost in the mail and chargeback.

    A full refund with the card coming back waits for return_received to move the cost back. A full refund where
    the buyer keeps the card (or it was lost) leaves the cost in 5000 and marks the card Lost. A partial refund
    leaves the card Sold. A chargeback adds ``dispute_fee_cents`` to the fee account.
    """
    require_writer(user, "refund sales")
    sale = _load_own_sale(session, sale_id)
    items_by_id = {item.id: item for item in sale.items}
    if len({refund.sale_item_id for refund in refunds}) != len(refunds):
        raise BookkeepingError("Each card can be in a refund only once.")
    if not 0 <= shipping_refund_cents <= sale.shipping_cents - sale.shipping_refunded_cents:
        raise BookkeepingError("The shipping refund can be at most what is left of the shipping the buyer paid.")
    for refund in refunds:
        item = items_by_id.get(refund.sale_item_id)
        if item is None or item.outcome != SaleItemOutcome.SOLD:
            raise BookkeepingError(f"Item {refund.sale_item_id} is not an open item of sale {sale.id}.")
        if refund.amount_cents <= 0 or item.refunded_cents + refund.amount_cents > item.price_cents:
            raise BookkeepingError(
                f"Refund on {item.card.serial} must be above zero and at most what is left of its price."
            )
    lines = _give_back(session, sale, refunds, shipping_refund_cents)
    lines += _fee_lines(session, sale, fee_returned_cents, dispute_fee_cents)
    for refund in refunds:
        item = items_by_id[refund.sale_item_id]
        if item.refunded_cents == item.price_cents and not card_coming_back:
            _mark_gone(item)
            lines += consigned_sales.owner_still_gets_lines(session, item)
    return _book_problem(session, user, sale, entry_date, f"Refund sale {sale.id}", lines, post_now)


def return_received(
    session: Session,
    user: User | None,
    *,
    sale_item_id: int,
    condition_ok: bool,
    entry_date: date,
    post_now: bool = False,
) -> JournalEntry | None:
    """B5 B: Jaren marks the return. OK: cost back to 1290 and card to Hold. Damaged, or it never came back: card Lost,
    cost stays in 5000.

    Also for eBay, where the refund itself comes in with a payout, often after the card: the price counts as given
    back from now on, so Performance and the lots don't go on counting the sale.

    Someone else's card (#294) has no cost to move. Back OK: its owner is owed nothing for it any more. Not back: we
    still owe them their part."""
    require_writer(user, "receive returns")
    item = session.get(SaleItem, sale_item_id)
    if item is None or item.outcome != SaleItemOutcome.SOLD:
        raise BookkeepingError(f"Item {sale_item_id} is not waiting for a return.")
    if item.sale.channel == Channel.CONSIGNMENT:
        raise BookkeepingError(UNDO_CONSIGNMENT_SALE)
    lines: list[LineInput] = []
    if item.sale.channel not in OWN_SALE_CHANNELS:
        lines += consigned_sales.held_refund_lines(session, item)
        item.refunded_cents = item.price_cents
    if condition_ok:
        lines += _cost_back_lines(session, item)
        item.outcome = SaleItemOutcome.RETURNED
    else:
        _mark_gone(item)
        if item.sale.channel == Channel.EBAY and item.card.status == CardStatus.LOST:
            track_claim(session, item.card, item.sale.sale_date)
        lines += consigned_sales.owner_still_gets_lines(session, item)
        audit.log(session, user, "card.lost", "card", item.card_id, f"{item.card.serial}, sale {item.sale_id}")
    if not any(line.debit_cents or line.credit_cents for line in lines) and (
        item.card.is_someone_elses or not condition_ok
    ):
        return None
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=f"Return {item.card.serial}, sale {item.sale_id}",
        source=EntrySource.REFUND,
        channel=item.sale.channel,
        lines=lines,
        post_now=post_now,
    )


def write_off_card(
    session: Session, user: User | None, *, card_id: int, reason: str, entry_date: date, post_now: bool = False
) -> JournalEntry:
    """B5 B, lost or damaged in our stock: debit 5000, credit 1290 at the card's cost; card Lost / gone."""
    require_writer(user, "write off cards")
    if not reason.strip():
        raise BookkeepingError("A write-off needs a reason.")
    card = load_card(session, card_id)
    if card.status in {CardStatus.SOLD, CardStatus.LOST}:
        raise BookkeepingError(f"Card {card.serial} is already {card.status.value}.")
    if card.is_someone_elses:
        raise BookkeepingError(
            f"{card.serial} belongs to {card.consignment.contact.name}. Mark it lost under Inventory › Consignment."
        )
    was_single = card.group_count == 1
    card_leaving(session, [card], Channel.NONE)
    cost = take_one_sold(card, Channel.NONE)
    if was_single:
        card.status, card.sold_channel = CardStatus.LOST, None
        consigned_sales.leave(session, card, entry_date)
    description = f"Written off: {card.description} ({reason.strip()})"
    lines = [
        LineInput(
            acct.account_id(session, acct.COST_OF_GOODS_SOLD),
            debit_cents=cost,
            description=description,
            card_id=card.id,
        ),
        LineInput(
            acct.account_id(session, acct.CARD_INVENTORY), credit_cents=cost, description=description, card_id=card.id
        ),
    ]
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=f"Write-off {card.serial}",
        source=EntrySource.WRITE_OFF,
        lines=lines,
        post_now=post_now,
    )


def _mark_gone(item: SaleItem) -> None:
    """The sold card is not coming back. A group it was sold from is still in stock, so that keeps its status."""
    item.outcome = SaleItemOutcome.LOST_OR_REFUNDED
    if item.card.status == CardStatus.SOLD:
        item.card.status = CardStatus.LOST


def _load_own_sale(session: Session, sale_id: int) -> Sale:
    sale = session.get(Sale, sale_id)
    if sale is None:
        raise BookkeepingError(f"Sale {sale_id} does not exist.")
    if sale.channel == Channel.CONSIGNMENT:
        raise BookkeepingError(UNDO_CONSIGNMENT_SALE)
    if sale.channel not in OWN_SALE_CHANNELS:
        raise BookkeepingError(f"Sale {sale.id} is a {sale.channel.value} sale: its refund comes in with the payout.")
    return sale


def _give_back(session: Session, sale: Sale, refunds: list[ItemRefund], shipping_cents: int) -> list[LineInput]:
    """Debit 4000 per item (for someone else's card its owner and our fee), 4110 for shipping, and 2230 for the tax on
    the refunded price (B5 C), then credit the account the buyer paid into. The sale remembers what was given back, so
    nothing goes back twice."""
    items_by_id = {item.id: item for item in sale.items}
    lines = [
        LineInput(
            account_id,
            debit_cents=cents,
            description=items_by_id[r.sale_item_id].card.description,
            card_id=items_by_id[r.sale_item_id].card_id,
        )
        for r in refunds
        for account_id, cents in consigned_sales.take_back(session, items_by_id[r.sale_item_id], r.amount_cents)
    ]
    refunded_price = sum(r.amount_cents for r in refunds)
    refunded_before = sum(item.refunded_cents for item in sale.items)
    # The difference of two running totals, so that several refunds together never round past the tax charged.
    tax_refund = _tax_share_cents(sale, refunded_before + refunded_price) - _tax_share_cents(sale, refunded_before)
    for refund in refunds:
        items_by_id[refund.sale_item_id].refunded_cents += refund.amount_cents
    sale.shipping_refunded_cents += shipping_cents
    lines += [
        LineInput(acct.account_id(session, acct.EBAY_SHIPPING_INCOME), debit_cents=shipping_cents),
        LineInput(acct.account_id(session, acct.SALES_TAX), debit_cents=tax_refund),
        LineInput(_sale_payment_account_id(session, sale), credit_cents=refunded_price + shipping_cents + tax_refund),
    ]
    return lines


def _tax_share_cents(sale: Sale, refunded_price_cents: int) -> int:
    """The part of the sale's tax that belongs to the refunded price."""
    total_price = sum(item.price_cents for item in sale.items)
    if not sale.tax_cents or not total_price:
        return 0
    share, _rest = split_proportional(sale.tax_cents, [refunded_price_cents, total_price - refunded_price_cents])
    return share


def _cost_back_lines(session: Session, item: SaleItem) -> list[LineInput]:
    put_back(item.card, item.cost_cents)
    description = f"Back in stock: {item.card.description}"
    return [
        LineInput(
            acct.account_id(session, acct.CARD_INVENTORY),
            debit_cents=item.cost_cents,
            description=description,
            card_id=item.card_id,
        ),
        LineInput(
            acct.account_id(session, acct.COST_OF_GOODS_SOLD),
            credit_cents=item.cost_cents,
            description=description,
            card_id=item.card_id,
        ),
    ]


def _fee_lines(session: Session, sale: Sale, fee_returned_cents: int, dispute_fee_cents: int) -> list[LineInput]:
    if not fee_returned_cents and not dispute_fee_cents:
        return []
    fee_code = FEE_ACCOUNT_BY_PAYMENT_METHOD.get(acct.PaymentMethod(sale.payment_method))
    if fee_code is None:
        raise BookkeepingError(f"{sale.payment_method} charges no fees, so there is no fee to return or add.")
    fee_id = acct.account_id(session, fee_code)
    payment_id = _sale_payment_account_id(session, sale)
    return [
        LineInput(payment_id, debit_cents=fee_returned_cents, description="Fee returned"),
        LineInput(fee_id, credit_cents=fee_returned_cents, description="Fee returned"),
        LineInput(fee_id, debit_cents=dispute_fee_cents, description="Dispute fee"),
        LineInput(payment_id, credit_cents=dispute_fee_cents, description="Dispute fee"),
    ]


def _sale_payment_account_id(session: Session, sale: Sale) -> int:
    return acct.payment_account_id(session, acct.PaymentMethod(sale.payment_method))


def _book_problem(
    session: Session,
    user: User | None,
    sale: Sale,
    entry_date: date,
    reference: str,
    lines: list[LineInput],
    post_now: bool,
) -> JournalEntry:
    return book(
        session,
        user,
        entry_date=entry_date,
        reference=reference,
        source=EntrySource.REFUND,
        channel=sale.channel,
        lines=lines,
        contact_id=sale.buyer_contact_id,
        post_now=post_now,
    )
