"""When a sale goes wrong: cancels, refunds, returns, disputes and write-offs (flowchart B5).

These functions handle direct and in-person sales, where the money moved through our own accounts.
eBay and Whatnot refunds and holds arrive inside their payouts (B2, B3) and are booked by the import.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import (
    Card,
    CardStatus,
    Channel,
    EntrySource,
    JournalEntry,
    JournalLine,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
    User,
)
from ..money import split_proportional
from ..permissions import Permission, require
from . import accounts as acct
from . import consigned_sales, low_value_cards, order_refunds, selling_places
from .booking import book
from .cards import GONE_STATUSES, SELLABLE_STATUSES, card_leaving, load_card, put_back, take_one_sold
from .ledger import LineInput, require_open_period
from .lost_cards import track_claim

UNDO_CONSIGNMENT_SALE = (
    "A seller sold this one for us. Undo its entry in Bookkeeping instead: the card is then with them."
)


@dataclass(frozen=True)
class ItemRefund:
    sale_item_id: int
    amount_cents: int


@dataclass(frozen=True)
class WrittenOff:
    entry: JournalEntry
    cards: list[Card]
    left_out: list[Card]  # sold, already gone, at the grader, or without a cost
    listed: list[Card]  # of ``cards``: maybe still for sale on eBay


@dataclass(frozen=True)
class PileRefund:
    """For low-value cards sold by count. The money and the cards can come at different times, so one of the two can
    be 0."""

    pile_item_id: int
    amount_cents: int
    cards_back: int


def cancel_sale(
    session: Session, user: User | None, *, sale_id: int, entry_date: date, post_now: bool = False
) -> JournalEntry:
    """B5 B, cancelled before shipping: give back what is left of the price, shipping and tax after earlier refunds;
    cost back to 1290; cards to Hold."""
    require(user, "cancel sales", Permission.REFUND)
    sale = _load_own_sale(session, sale_id)
    items = [item for item in sale.items if item.outcome == SaleItemOutcome.SOLD]
    pile_refunds = [
        PileRefund(item.id, item.price_cents - item.refunded_cents, item.count - item.returned)
        for item in sale.pile_items
        if item.refunded_cents < item.price_cents or item.returned < item.count
    ]
    if not items and not pile_refunds:
        raise BookkeepingError(f"Sale {sale.id} has nothing left to cancel.")
    lines = _give_back(
        session,
        sale,
        [ItemRefund(item.id, item.price_cents - item.refunded_cents) for item in items],
        pile_refunds,
        sale.shipping_cents - sale.shipping_refunded_cents,
    )
    for item in items:
        lines += _cost_back_lines(session, item)
        item.outcome = SaleItemOutcome.CANCELLED
    return _book_problem(session, user, sale, entry_date, f"Cancel sale {sale.id}", lines, pile_refunds, post_now)


def refund_sale(
    session: Session,
    user: User | None,
    *,
    sale_id: int,
    entry_date: date,
    refunds: list[ItemRefund],
    pile_refunds: Sequence[PileRefund] = (),
    shipping_refund_cents: int = 0,
    card_coming_back: bool = True,
    fee_returned_cents: int = 0,
    dispute_fee_cents: int = 0,
    post_now: bool = False,
) -> JournalEntry | None:
    """B5 B: refund, return, lost in the mail and chargeback.

    A full refund with the card coming back waits for return_received to move the cost back. A full refund where
    the buyer keeps the card (or it was lost) leaves the cost in 5000 and marks the card Lost. A partial refund
    leaves the card Sold. ``pile_refunds`` say themselves how many low-value cards are back in the pile. A chargeback
    adds ``dispute_fee_cents`` to the fee account. None when nothing is booked: someone else's low-value cards that came
    back after a part of their money did.
    """
    require(user, "refund sales", Permission.REFUND)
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
    _check_pile_refunds(sale, pile_refunds)
    lines = _give_back(session, sale, refunds, pile_refunds, shipping_refund_cents)
    lines += _fee_lines(session, sale, fee_returned_cents, dispute_fee_cents)
    if pile_refunds and not any(line.debit_cents or line.credit_cents for line in lines):
        require_open_period(session, entry_date)
        _put_in_pile(session, user, sale, pile_refunds, entry_date, None)
        return None
    for refund in refunds:
        item = items_by_id[refund.sale_item_id]
        if item.refunded_cents == item.price_cents and not card_coming_back:
            _mark_gone(item)
            lines += consigned_sales.owner_still_gets_lines(session, item)
    return _book_problem(session, user, sale, entry_date, f"Refund sale {sale.id}", lines, pile_refunds, post_now)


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
    require(user, "receive returns", Permission.REFUND)
    item = session.get(SaleItem, sale_item_id)
    if item is None or item.outcome != SaleItemOutcome.SOLD:
        raise BookkeepingError(f"Item {sale_item_id} is not waiting for a return.")
    if item.sale.channel == Channel.CONSIGNMENT:
        raise BookkeepingError(UNDO_CONSIGNMENT_SALE)
    lines: list[LineInput] = []
    if not selling_places.is_own_sale(item.sale.channel):
        lines += consigned_sales.held_refund_lines(session, item, item.price_cents - item.refunded_cents)
        item.refunded_cents = item.price_cents
    if condition_ok:
        lines += _cost_back_lines(session, item)
        item.outcome = SaleItemOutcome.RETURNED
    else:
        _never_came_back(session, user, item)
        lines += consigned_sales.owner_still_gets_lines(session, item)
    order_refunds.put_on_sale(session, item.sale)
    if not any(line.debit_cents or line.credit_cents for line in lines):
        if condition_ok:  # nothing to book, such as for a card that cost nothing: the log has the day
            require_open_period(session, entry_date)
            detail = f"{entry_date.isoformat()}, {item.card.serial}, sale {item.sale_id}"
            audit.log(session, user, "card.returned", "card", item.card_id, detail)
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


def refunded_by_ebay(session: Session, item: SaleItem) -> None:
    """``return_received`` for a card that never came back, by CARDLOT itself: eBay has said that the buyer got their
    money back because it never arrived (#318). For a card of our own only, where this books nothing."""
    if item.sale.channel != Channel.EBAY or item.card.is_someone_elses or item.outcome != SaleItemOutcome.SOLD:
        raise BookkeepingError(f"Item {item.id} needs a person to say what happened to it.")
    item.refunded_cents = item.price_cents
    _never_came_back(session, None, item)


def _never_came_back(session: Session, user: User | None, item: SaleItem) -> None:
    _mark_gone(item)
    if item.sale.channel == Channel.EBAY and item.card.status == CardStatus.LOST:
        track_claim(session, item.card, item.sale.sale_date)
    audit.log(session, user, "card.lost", "card", item.card_id, f"{item.card.serial}, sale {item.sale_id}")


def pile_cards_returned(
    session: Session,
    user: User | None,
    *,
    pile_item_id: int,
    cards_back: int,
    entry_date: date,
    post_now: bool = False,
) -> JournalEntry | None:
    """The same for low-value cards that eBay sold by count (#476): ``cards_back`` of them are in their pile again, at
    what they cost. Their share of the price counts as given back, for the refund itself comes in with a payout. None
    when there is nothing to book."""
    require(user, "receive returns", Permission.REFUND)
    item = session.get(SalePileItem, pile_item_id)
    sale = session.get(Sale, item.sale_id) if item is not None else None
    if sale is None or sale.channel != Channel.EBAY:
        raise BookkeepingError(f"Low-value cards {pile_item_id} are not from an eBay sale.")
    if not 1 <= cards_back <= item.count - item.returned:
        raise BookkeepingError(f"Between 1 and {item.count - item.returned:,} of {item.description} can come back.")
    refund_cents = order_refunds.pile_price(item, item.returned, item.returned + cards_back)
    lines = consigned_sales.held_refund_lines(session, item, refund_cents)
    lines += _pile_cost_back_lines(session, item, cards_back)
    item.refunded_cents += refund_cents
    item.returned += cards_back
    order_refunds.put_on_sale(session, sale)
    back = [PileRefund(item.id, refund_cents, cards_back)]
    if not any(line.debit_cents or line.credit_cents for line in lines):
        require_open_period(session, entry_date)
        _put_in_pile(session, user, sale, back, entry_date, None)
        return None
    return _book_problem(session, user, sale, entry_date, f"Refund sale {sale.id}", lines, back, post_now)


def write_off_card(
    session: Session, user: User | None, *, card_id: int, reason: str, entry_date: date, post_now: bool = False
) -> JournalEntry:
    """B5 B, lost or damaged in our stock: debit 5000, credit 1290 at the card's cost; card Lost / gone."""
    require(user, "write off cards", Permission.BULK_CHANGE)
    if not reason.strip():
        raise BookkeepingError("A write-off needs a reason.")
    card = load_card(session, card_id)
    if card.status in GONE_STATUSES:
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


def write_off_cards(
    session: Session,
    user: User | None,
    *,
    card_ids: Sequence[int],
    reason: str,
    entry_date: date,
    given_away: bool = False,
    post_now: bool = False,
) -> WrittenOff:
    """Several cards of ours at once, in one entry: lost or damaged (5000), or given away as marketing (6000, like the
    giveaways from the low-value pile). A group goes as a whole. Undoing the entry puts all of them back."""
    require(user, "write off cards", Permission.BULK_CHANGE)
    if not reason.strip():
        raise BookkeepingError("Say why, in a few words.")
    chosen = [load_card(session, card_id) for card_id in dict.fromkeys(card_ids)]
    cards = [card for card in chosen if card.status in SELLABLE_STATUSES and card.cost_cents]
    if not cards:
        raise BookkeepingError(
            "None of these cards can be written off: they are sold, lost, away, or have no cost in the books."
        )
    listed = card_leaving(session, cards, Channel.NONE, whole_groups=True)
    what = "Given away" if given_away else "Written off"
    account_id = acct.account_id(session, acct.ADVERTISING if given_away else acct.COST_OF_GOODS_SOLD)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = []
    for card in cards:
        description = f"{what}: {card.description} ({reason.strip()})"
        lines += [
            LineInput(account_id, debit_cents=card.cost_cents, description=description, card_id=card.id),
            LineInput(inventory_id, credit_cents=card.cost_cents, description=description, card_id=card.id),
        ]
        card.status, card.sold_channel = CardStatus.GIVEN_AWAY if given_away else CardStatus.LOST, None
    named = cards[0].serial if len(cards) == 1 else f"{len(cards)} cards"
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=f"{what}: {named}, {reason.strip()}",
        source=EntrySource.WRITE_OFF,
        lines=lines,
        post_now=post_now,
    )
    for card in cards:
        action = "card.given_away" if given_away else "card.written_off"
        audit.log(session, user, action, "card", card.id, f"{card.serial}, {reason.strip()}")
    return WrittenOff(entry, cards, [card for card in chosen if card not in cards], listed)


def cards_given_away(session: Session, date_from: date, date_to: date) -> low_value_cards.Pool:
    """How many logged cards were given away between the dates, and what they cost."""
    rows = session.execute(
        select(Card.group_count, JournalLine.debit_cents)
        .join(JournalLine, JournalLine.card_id == Card.id)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(
            JournalEntry.source == EntrySource.WRITE_OFF,
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.entry_date.between(date_from, date_to),
            JournalLine.account_id == acct.account_id(session, acct.ADVERTISING),
            JournalLine.debit_cents > 0,
        )
    ).all()
    return low_value_cards.Pool(sum(count for count, _ in rows), sum(cost for _, cost in rows))


def _mark_gone(item: SaleItem) -> None:
    """The sold card is not coming back. A group it was sold from is still in stock, so that keeps its status."""
    item.outcome = SaleItemOutcome.LOST_OR_REFUNDED
    if item.card.status == CardStatus.SOLD:
        item.card.status = CardStatus.LOST


def _load_own_sale(session: Session, sale_id: int) -> Sale:
    sale = session.get(Sale, sale_id)
    if sale is None:
        raise BookkeepingError("This sale isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    if sale.channel == Channel.CONSIGNMENT:
        raise BookkeepingError(UNDO_CONSIGNMENT_SALE)
    if not selling_places.is_own_sale(sale.channel):
        raise BookkeepingError(f"Sale {sale.id} is a {sale.channel.value} sale: its refund comes in with the payout.")
    return sale


def _check_pile_refunds(sale: Sale, refunds: Sequence[PileRefund]) -> None:
    items_by_id = {item.id: item for item in sale.pile_items}
    if len({refund.pile_item_id for refund in refunds}) != len(refunds):
        raise BookkeepingError("The same low-value cards can be in a refund only once.")
    for refund in refunds:
        item = items_by_id.get(refund.pile_item_id)
        if item is None:
            raise BookkeepingError(f"Sale {sale.id} has no low-value cards {refund.pile_item_id}.")
        if not 0 <= refund.amount_cents <= item.price_cents - item.refunded_cents:
            raise BookkeepingError(f"The refund on {item.description} can be at most what is left of its price.")
        if not 0 <= refund.cards_back <= item.count - item.returned:
            raise BookkeepingError(f"Only {item.count - item.returned:,} of {item.description} can still come back.")
        if not refund.amount_cents and not refund.cards_back:
            raise BookkeepingError(f"Say what was refunded on {item.description}, or how many cards came back.")
        if item.consignment and not refund.amount_cents and not item.refunded_cents:
            owner = item.consignment.contact.name
            raise BookkeepingError(f"{item.description}: cards of {owner}. Save them with the money that goes back.")


def _give_back(
    session: Session,
    sale: Sale,
    refunds: list[ItemRefund],
    pile_refunds: Sequence[PileRefund],
    shipping_cents: int,
) -> list[LineInput]:
    """Debit 4000 per item (for someone else's card its owner and our fee), 4110 for shipping, and 2230 for the tax on
    what is refunded (B5 C), then credit the account the buyer paid into. Low-value cards that came back bring their
    cost along. The sale remembers what was given back, so nothing goes back twice."""
    items_by_id = {item.id: item for item in sale.items}
    pile_items_by_id = {item.id: item for item in sale.pile_items}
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
    lines += [
        LineInput(account_id, debit_cents=cents, description=_pile_words(pile_items_by_id[r.pile_item_id]))
        for r in pile_refunds
        for account_id, cents in consigned_sales.take_back(session, pile_items_by_id[r.pile_item_id], r.amount_cents)
    ]
    refunded_price = sum(r.amount_cents for r in [*refunds, *pile_refunds])
    tax_before = refunded_tax_cents(sale)
    for refund in refunds:
        items_by_id[refund.sale_item_id].refunded_cents += refund.amount_cents
    for refund in pile_refunds:
        item = pile_items_by_id[refund.pile_item_id]
        lines += _pile_cost_back_lines(session, item, refund.cards_back)
        item.refunded_cents += refund.amount_cents
        item.returned += refund.cards_back
        lines += consigned_sales.pile_refund_lines(session, item)
    sale.shipping_refunded_cents += shipping_cents
    # The difference of two running totals, so that several refunds together never round past the tax charged.
    tax_refund = refunded_tax_cents(sale) - tax_before
    lines += [
        LineInput(acct.account_id(session, acct.EBAY_SHIPPING_INCOME), debit_cents=shipping_cents),
        LineInput(acct.account_id(session, acct.SALES_TAX), debit_cents=tax_refund, tax_state=sale.buyer_state),
        LineInput(_sale_payment_account_id(session, sale), credit_cents=refunded_price + shipping_cents + tax_refund),
    ]
    return lines


def refunded_tax_cents(sale: Sale) -> int:
    """The sales tax that went back to the buyer with every refund so far."""
    items = [*sale.items, *sale.pile_items]
    taxed, refunded = sum(item.price_cents for item in items), sum(item.refunded_cents for item in items)
    if sale.shipping_taxed:
        taxed, refunded = taxed + sale.shipping_cents, refunded + sale.shipping_refunded_cents
    if not sale.tax_cents or not taxed:
        return 0
    share, _rest = split_proportional(sale.tax_cents, [refunded, taxed - refunded])
    return share


def returned_cost_cents(item: SaleItem | SalePileItem) -> int:
    """The cost of what is back in stock from a sale."""
    if isinstance(item, SalePileItem):
        return pile_cost(item, 0, item.returned)
    return item.cost_cents if item.outcome in (SaleItemOutcome.RETURNED, SaleItemOutcome.CANCELLED) else 0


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


def _pile_words(item: SalePileItem) -> str:
    return f"{item.count:,} x {item.description}"


def pile_cost(item: SalePileItem, first: int, last: int) -> int:
    """What the cards after ``first`` up to ``last`` cost when they were sold. The difference of two running totals, so
    that all of them together bring back exactly what was booked."""
    return item.cost_cents * last // item.count - item.cost_cents * first // item.count


def _pile_cost_back_lines(session: Session, item: SalePileItem, cards: int) -> list[LineInput]:
    cost = pile_cost(item, item.returned, item.returned + cards)
    description = f"Back in the pile: {cards:,} x {item.description}"
    return [
        LineInput(acct.account_id(session, acct.CARD_INVENTORY), debit_cents=cost, description=description),
        LineInput(acct.account_id(session, acct.COST_OF_GOODS_SOLD), credit_cents=cost, description=description),
    ]


def _fee_lines(session: Session, sale: Sale, fee_returned_cents: int, dispute_fee_cents: int) -> list[LineInput]:
    if not fee_returned_cents and not dispute_fee_cents:
        return []
    if not selling_places.keeps_fee(sale):
        raise BookkeepingError(f"{sale.payment_method} charges no fees, so there is no fee to return or add.")
    fee_id = acct.account_id(session, selling_places.fee_account(sale))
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
    pile_refunds: Sequence[PileRefund],
    post_now: bool,
) -> JournalEntry:
    """The entry, and the low-value cards that go back in the pile with it."""
    entry = book(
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
    _put_in_pile(session, user, sale, pile_refunds, entry_date, entry)
    return entry


def _put_in_pile(
    session: Session,
    user: User | None,
    sale: Sale,
    pile_refunds: Sequence[PileRefund],
    day: date,
    entry: JournalEntry | None,
) -> None:
    items_by_id = {item.id: item for item in sale.pile_items}
    for refund in pile_refunds:
        if refund.cards_back:
            item = items_by_id[refund.pile_item_id]
            cost = pile_cost(item, item.returned - refund.cards_back, item.returned)
            move = low_value_cards.came_back(
                session,
                user,
                day=day,
                entry=entry,
                cards=refund.cards_back,
                cost_cents=cost,
                note=item.description,
                pile_id=item.pile_id,
            )
            if entry is None:
                move.sale_pile_item_id = item.id
