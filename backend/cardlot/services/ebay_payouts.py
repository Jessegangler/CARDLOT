"""eBay payouts, from the dropped CSV to posted sales, fees, labels and cost of goods (flowchart B2). Whatnot payouts
(services/whatnot_payouts.py) are booked here too, from their stored lines on: ``PLATFORMS`` says what differs.

Steps: parse the file -> refuse duplicates -> store every row as a payout line -> match order lines to cards
(services/ebay_matching.py) -> build the payout entry and the COGS entry as Drafts -> run the
checks -> post both on their own when everything passes and the importer is the approver. Anything else waits
on Jesse's review list. Never guessed: a line the app cannot place goes to 9000 Clearing, flagged.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, ImportRefused
from ..imports import ebay_payout
from ..models import (
    HISTORY_SOURCES,
    Card,
    Channel,
    DoubleSale,
    EntrySource,
    EntryStatus,
    JournalEntry,
    JournalLine,
    LowValueMove,
    MatchMethod,
    Payout,
    PayoutLine,
    PayoutLineItem,
    PayoutStatus,
    Sale,
    SaleItem,
    SalePileItem,
    User,
)
from ..money import split_even, split_proportional
from ..permissions import Permission, may, require
from . import accounts as acct
from . import (
    consigned_sales,
    ebay_group_orders,
    ebay_matching,
    ledger,
    low_value_cards,
    order_refunds,
    whatnot_matching,
)
from .cards import SELLABLE_STATUSES, card_leaving, take_one_sold
from .ledger import LineInput
from .named_piles import check_pile
from .order_refunds import REFUND
from .payout_deposits import DEPOSIT_LAG, FindDeposit, date_by_bank, named_deposit
from .show_prices import card_weight

REVIEW_CONSIGNED_REFUND = (
    "This order has a card that belongs to someone else. The refund is held in 9000 until you say in Returns whether "
    "the card came back."
)
MAX_TITLE_SUGGESTIONS = 5

ORDER, LABEL, HOLD, FEE, PURCHASE, TRANSFER = "order", "label", "hold", "fee", "purchase", "transfer"


@dataclass(frozen=True)
class Platform:
    """B2 D: where the money of a payout goes on each platform. Positive money in is a credit, money out a debit."""

    name: str
    fees: str
    holds: str

    @property
    def account_by_kind(self) -> dict[str, str]:
        return {LABEL: acct.SHIPPING_AND_POSTAGE, HOLD: self.holds, FEE: self.fees}


PLATFORMS = {
    Channel.EBAY: Platform("eBay", acct.EBAY_FEES, acct.EBAY_HOLDS),
    Channel.WHATNOT: Platform("Whatnot", acct.WHATNOT_FEES, acct.WHATNOT_HOLDS),
}
PAYOUT_REFERENCE = "{platform} Payout {ref}"
COGS_REFERENCE = "COGS - {platform} payout {ref}"

CHECK_FILE_TOTAL = "Lines do not add up to the file's payout amount ({lines} vs {file} cents)."
CHECK_UNMATCHED = "{count} order line(s) have no card yet."
REVIEW_SEVERAL = (
    "This order sold {count} cards at once, but only {here} of {serial} {is_are} here. Pick the group they came from, "
    "or correct its count first."
)
REVIEW_PILE_SHORT = (
    "This order sold {count:,} low-value cards, but {pile} has {left:,} left. "
    "Pick another pile, or count this one first."
)
REVIEW_SEVERAL_LOTS = "This order sold {count} of a listing with several cards. Pick every card that was sold."
REVIEW_OPEN_SHOW = "{serial} is in a Whatnot show that is still open. Save the results of the show first."
REVIEW_PURCHASE = "eBay purchase paid from eBay funds: record it as a purchase (B1). Held in 9000."
REVIEW_UNKNOWN = "Unknown line type '{raw}': held in 9000 for the approver."
REVIEW_RESIDUAL = "Line parts do not add up to its net amount: {cents} cents held in 9000."


@dataclass(frozen=True)
class PickedCard:
    """A card that a line sold. ``count`` is how many, for one that is a group."""

    card_id: int
    count: int = 1


def import_ebay_file(
    session: Session,
    user: User | None,
    data: bytes | str,
    file_name: str = "",
    only_payout: str | None = None,
    by_itself: bool = False,
    find_deposit: FindDeposit = named_deposit,
) -> list[Payout]:
    """Import every payout in the file, or only the one named, all or nothing. Raises ImportRefused with the reason.
    ``by_itself``: CARDLOT fetched it without a person (#229). Then it always stays a draft for Jesse.
    ``find_deposit``: how the deposit is known, for the day of the entries."""
    if not by_itself:
        require(user, "import payouts", Permission.KEEP_BOOKS)
    parsed = ebay_payout.parse(data)
    rows_by_payout = _group_rows_by_payout(parsed)
    single_payout = len(rows_by_payout) == 1
    if only_payout is not None:
        if only_payout not in rows_by_payout:
            raise ImportRefused(f"{file_name} has no payout {only_payout}. Nothing was imported.")
        rows_by_payout = {only_payout: rows_by_payout[only_payout]}
    already = session.scalars(
        select(Payout.payout_ref).where(Payout.channel == Channel.EBAY, Payout.payout_ref.in_(rows_by_payout))
    ).all()
    if already:
        raise ImportRefused(f"Payout {', '.join(already)} is already booked. Nothing was imported.")
    in_history = _payouts_in_history(session, list(rows_by_payout))
    if in_history:
        raise ImportRefused(f"Payout {', '.join(in_history)} is already in the history. Nothing was imported.")
    payouts = []
    for ref, rows in rows_by_payout.items():
        payout = _create_payout(session, ref, rows, parsed.file_amount if single_payout else None, file_name)
        for line in payout.lines:
            _auto_match(session, payout, line)
        date_by_bank(session, payout, find_deposit)
        rebuild_entries(session, user, payout)
        payouts.append(payout)
    return payouts


def payout_refs(data: bytes | str) -> list[str]:
    """The payouts a file holds. Raises ImportRefused when it holds none, or rows that belong to no payout."""
    return list(_group_rows_by_payout(ebay_payout.parse(data)))


def match_line(session: Session, user: User | None, payout: Payout, line_id: int, card_id: int) -> Payout:
    """Jesse picks the card for an unmatched order line (review list), then the entries are rebuilt."""
    line = next((line for line in payout.lines if line.id == line_id), None)
    count = line.quantity if line is not None else None
    return match_line_to_cards(session, user, payout, line_id, [PickedCard(card_id, count or 1)])


def match_line_to_cards(
    session: Session, user: User | None, payout: Payout, line_id: int, picked: Sequence[PickedCard]
) -> Payout:
    """The same for a lot: every card that this line sold."""
    line = _line_to_match(session, user, payout, line_id)
    if not picked or any(each.count < 1 for each in picked):
        raise BookkeepingError("Pick at least one card.")
    if len({each.card_id for each in picked}) != len(picked):
        raise BookkeepingError("A card is picked twice.")
    sold = []
    for each in picked:
        card = session.get(Card, each.card_id)
        if card is None:
            raise BookkeepingError("This card isn't in CARDLOT any more. Nothing was changed. Load this page again.")
        sold.append((card, each.count))
    attach_cards(session, payout, line, sold, MatchMethod.MANUAL)
    if line.card_id is None:
        raise BookkeepingError(line.review_reason)
    ebay_group_orders.cancelled(session, line.order_number)  # they may wait in the group it was taken for before
    return rebuild_entries(session, user, payout)


def match_line_to_pile(
    session: Session, user: User | None, payout: Payout, line_id: int, picked: ebay_matching.FromPile
) -> Payout:
    """The same for low-value cards sold by count: which pile, and how many cards in all."""
    line = _line_to_match(session, user, payout, line_id)
    if picked.count < 1:
        raise BookkeepingError("Say how many low-value cards were sold.")
    _attach_pile(session, payout, line, picked, MatchMethod.MANUAL)
    if line.pile_item_id is None:
        raise BookkeepingError(line.review_reason)
    return rebuild_entries(session, user, payout)


def _line_to_match(session: Session, user: User | None, payout: Payout, line_id: int) -> PayoutLine:
    require(user, "match payout lines", Permission.KEEP_BOOKS)
    _require_draft(payout)
    line = next((line for line in payout.lines if line.id == line_id), None)
    if line is None or line.kind != ORDER or _is_placed(line):
        raise BookkeepingError(
            "This line has its card already, or isn't a sale. Nothing was changed. Load this page again."
        )
    date_by_bank(session, payout)  # the entries are made again
    return line


def _is_placed(line: PayoutLine) -> bool:
    """CARDLOT knows what this order line sold."""
    return line.card_id is not None or line.pile_item_id is not None


def approve_payout(session: Session, user: User | None, payout: Payout) -> Payout:
    """Jesse posts both entries together (never apart, B11 A). Lines held in 9000 stay flagged for month end."""
    require(user, "approve payouts", Permission.POST)
    _require_draft(payout)
    if payout.failed_checks:
        raise BookkeepingError(f"Fix the failed checks first: {payout.failed_checks}")
    _follow_bank(session, payout)
    _post_both(session, user, payout)
    return payout


def _follow_bank(session: Session, payout: Payout) -> None:
    """The bank may show the deposit only since the drafts were made. Both get its day, and so do the low-value cards
    that left their pile with them: stock on a date goes by that."""
    expected = payout.deposit_date
    date_by_bank(session, payout)
    if payout.deposit_date == expected:
        return
    for entry in _entries(session, payout):
        ledger.require_after_start(session, payout.deposit_date, entry.source)
        entry.entry_date = payout.deposit_date
        for move in session.scalars(select(LowValueMove).where(LowValueMove.entry_id == entry.id)):
            move.move_date = payout.deposit_date


def is_waiting_payout_entry(session: Session, entry: JournalEntry) -> bool:
    """One of the two entries of a payout that isn't approved yet."""
    waiting = select(Payout.id).where(
        or_(Payout.entry_id == entry.id, Payout.cogs_entry_id == entry.id), Payout.status == PayoutStatus.DRAFT
    )
    return session.scalars(waiting).first() is not None


def title_suggestions(session: Session, line: PayoutLine) -> list[Card]:
    """B2 A, third way: cards for sale whose description shares the most words with the eBay title. Before them the
    cards that the listing itself points to, when those are several."""
    if line.payout.channel == Channel.WHATNOT:
        waiting = whatnot_matching.suggestions(session, line, MAX_TITLE_SUGGESTIONS)
        if waiting:
            return waiting
    listed = [
        card
        for card in ebay_matching.find(session, line.custom_label, line.item_id).maybe
        if card.status in SELLABLE_STATUSES
    ]
    if listed:
        # The ones a person already marked as sold in this order first.
        return sorted(listed, key=lambda card: card.ebay_order_id != line.order_number)
    title_words = _words(line.title)
    if not title_words:
        return []
    candidates = session.scalars(select(Card).where(Card.status.in_(SELLABLE_STATUSES))).all()
    scored = [(len(title_words & _words(card.description)), card) for card in candidates]
    scored = [(score, card) for score, card in scored if score > 0]
    scored.sort(key=lambda pair: (-pair[0], pair[1].serial))
    return [card for _score, card in scored[:MAX_TITLE_SUGGESTIONS]]


def rebuild_entries(session: Session, user: User | None, payout: Payout) -> Payout:
    """(Re)build the two Draft entries from the stored lines, run the checks, and post when all is clean."""
    _require_draft(payout)
    _delete_draft_entries(session, user, payout)
    entry_lines: list[LineInput] = []
    for line in payout.lines:
        line_inputs, residual = _money_lines(session, line)
        entry_lines += line_inputs
        if residual:
            entry_lines.append(
                _signed(acct.account_id(session, acct.CLEARING), residual, line.description or line.raw_type)
            )
            line.review_reason = line.review_reason or REVIEW_RESIDUAL.format(cents=residual)
    entry_lines.append(
        _signed(acct.account_id(session, acct.BUSINESS_BANK), -payout.net_cents, f"Deposit {payout.payout_ref}")
    )
    payout.entry_id = _draft(session, user, payout, PAYOUT_REFERENCE, EntrySource.PAYOUT, entry_lines).id
    _take_from_piles(session, user, payout)
    cogs_lines = _cogs_lines(session, payout)
    payout.cogs_entry_id = (
        _draft(session, user, payout, COGS_REFERENCE, EntrySource.COGS, cogs_lines).id if cogs_lines else None
    )
    _store_net_after_fees(session, payout)
    payout.failed_checks = "\n".join(_failed_checks(session, payout))
    needs_review = any(line.review_reason for line in payout.lines)
    if not payout.failed_checks and not needs_review and may(user, Permission.POST):
        _post_both(session, user, payout)
    return payout


def _payouts_in_history(session: Session, refs: list[str]) -> list[str]:
    """B10 D: payouts booked in another program before go-live come in with the history; never book them twice."""
    references = select(JournalEntry.reference).where(JournalEntry.source.in_(HISTORY_SOURCES))
    # QuickBooks has the payout's number in the memo.
    memos = select(JournalLine.description).join(JournalEntry)
    memos = memos.where(JournalEntry.source == EntrySource.QUICKBOOKS_HISTORY)
    texts = [*session.scalars(references), *session.scalars(memos)]
    tokens = {token for text in texts for token in re.findall(r"[A-Za-z0-9-]+", text or "")}
    return [ref for ref in refs if ref in tokens]


def _group_rows_by_payout(parsed: ebay_payout.EbayFile) -> dict[str, list[ebay_payout.EbayRow]]:
    refs = parsed.payout_ids
    if not refs:
        raise ImportRefused("The file has no Payout ID. Nothing was imported.")
    grouped: dict[str, list[ebay_payout.EbayRow]] = defaultdict(list)
    for row in parsed.rows:
        if row.payout_id:
            grouped[row.payout_id].append(row)
        elif len(refs) == 1:
            grouped[refs[0]].append(row)
        else:
            raise ImportRefused(
                f"Row {row.row_number} has no Payout ID in a file with several payouts. "
                "Charges outside a payout come in with the monthly report. Nothing was imported."
            )
    return dict(grouped)


def _create_payout(
    session: Session, ref: str, rows: list[ebay_payout.EbayRow], file_amount: int | None, file_name: str
) -> Payout:
    payout_date = next((row.payout_date for row in rows if row.payout_date), None) or next(
        (row.txn_date for row in rows if row.txn_date), None
    )
    if payout_date is None:
        raise ImportRefused(f"Payout {ref} has no date. Nothing was imported.")
    payout = Payout(
        channel=Channel.EBAY,
        payout_ref=ref,
        payout_date=payout_date,
        deposit_date=payout_date + DEPOSIT_LAG,
        net_cents=sum(row.net for row in rows if row.kind != TRANSFER),
        file_amount_cents=file_amount,
        file_name=file_name,
        lines=[_payout_line(row) for row in rows],
    )
    session.add(payout)
    session.flush()
    return payout


def _payout_line(row: ebay_payout.EbayRow) -> PayoutLine:
    return PayoutLine(
        row_number=row.row_number,
        kind=row.kind,
        raw_type=row.raw_type,
        order_number=row.order_number,
        item_id=row.item_id,
        title=row.title,
        custom_label=row.custom_label,
        description=row.description,
        hold_reason=row.hold_reason,
        buyer_state=row.buyer_state,
        item_cents=row.item,
        shipping_cents=row.shipping,
        fees_json=json.dumps(row.fees),
        charity_cents=row.charity,
        ebay_tax_cents=row.ebay_tax,
        net_cents=row.net,
        quantity=row.quantity or None,
        review_reason=_review_for_kind(row.kind, row.raw_type),
    )


def _review_for_kind(kind: str, raw_type: str) -> str:
    if kind == PURCHASE:
        return REVIEW_PURCHASE
    if kind not in (ORDER, LABEL, REFUND, HOLD, FEE, TRANSFER):
        return REVIEW_UNKNOWN.format(raw=raw_type)
    return ""


def accept_cancelled_order(session: Session, order_number: str) -> None:
    """An order was cancelled after its payout came in as a draft: its lines no longer wait for a card. The drafts stay
    as they are, because the money is the same either way."""
    waiting = (
        select(PayoutLine)
        .join(Payout)
        .where(
            Payout.channel == Channel.EBAY,
            Payout.status == PayoutStatus.DRAFT,
            PayoutLine.kind == ORDER,
            PayoutLine.order_number == order_number,
            PayoutLine.card_id.is_(None),
            PayoutLine.pile_item_id.is_(None),
        )
    )
    for line in session.scalars(waiting):
        _, residual = _money_lines(session, line)
        line.review_reason = REVIEW_RESIDUAL.format(cents=residual) if residual else ""
        line.payout.failed_checks = "\n".join(_failed_checks(session, line.payout))
    session.flush()


def _is_cancelled_double_sale(session: Session, line: PayoutLine) -> bool:
    """The card sold another way and this eBay order was cancelled (#231, step 4): no sale, no cost. Its money goes
    where an order's always goes, so its refund takes it out again and only what eBay kept is left, as a fee."""
    cancelled = select(DoubleSale.id).where(
        DoubleSale.ebay_order_id == line.order_number, DoubleSale.cancelled_at.is_not(None)
    )
    return bool(line.order_number) and session.scalars(cancelled).first() is not None


def _auto_match(session: Session, payout: Payout, line: PayoutLine) -> None:
    if line.kind == ORDER and _is_cancelled_double_sale(session, line):
        line.review_reason = ""
        return
    if line.kind != ORDER or line.review_reason:
        return
    match = ebay_matching.find(session, line.custom_label, line.item_id)
    if match.pile is not None:
        in_all = ebay_matching.FromPile(match.pile.pile_id, match.pile.count * (line.quantity or 1))
        _attach_pile(session, payout, line, in_all, match.method)
    elif len(match.cards) == 1:
        _attach_card(session, payout, line, match.cards[0], match.method)
    elif match.cards and (line.quantity or 1) > 1:
        line.review_reason = REVIEW_SEVERAL_LOTS.format(count=line.quantity)
    elif match.cards:
        attach_cards(session, payout, line, [(card, 1) for card in match.cards], match.method)
    else:
        line.review_reason = match.problem


def _attach_card(session: Session, payout: Payout, line: PayoutLine, card: Card, method: MatchMethod) -> None:
    """Mark the card sold on eBay and record the sale. B2 B check 4: a card already sold is refused. A line for several
    of the same card takes that many out of the group, each with its share of the price and the cost (#476)."""
    attach_cards(session, payout, line, [(card, line.quantity or 1)], method)


def attach_cards(
    session: Session, payout: Payout, line: PayoutLine, sold: list[tuple[Card, int]], method: MatchMethod
) -> None:
    """Every card of the line, and how many of each: all of them or none. A lot has one price, shared by what each card
    is roughly worth, as at a card show (services/show_prices.py), or by the results of its Whatnot show.

    On Whatnot the results of the show marked the card sold already, so such a card is taken while its money waits."""
    on_whatnot = payout.channel == Channel.WHATNOT
    waiting = whatnot_matching.waiting_cards(session) if on_whatnot else {}
    for card, count in sold:
        if card.id in waiting and count == 1:
            continue
        if on_whatnot and whatnot_matching.is_in_open_show(session, card):
            line.review_reason = REVIEW_OPEN_SHOW.format(serial=card.serial)
            return
        if card.status not in SELLABLE_STATUSES:
            line.review_reason = f"Card {card.serial} is already {card.status.value}: it cannot be sold twice."
            return
        if card.group_count < count:
            line.review_reason = REVIEW_SEVERAL.format(
                count=count, here=card.group_count, serial=card.serial, is_are="is" if card.group_count == 1 else "are"
            )
            return
    sale = _sale_of(session, payout, line)
    items = []
    weights = [
        count * ((waiting[card.id].sold_cents if card.id in waiting else 0) or card_weight(card, by_cost=True))
        for card, count in sold
    ]
    prices = split_proportional(line.item_cents, weights)
    if on_whatnot:  # sold without a show: it may still be live on eBay
        card_leaving(session, [card for card, _ in sold if card.id not in waiting], Channel.WHATNOT)
    for (card, count), card_price in zip(sold, prices, strict=True):
        for price in split_even(card_price, count):
            cost = card.cost_cents if card.id in waiting else take_one_sold(card, payout.channel)
            item = SaleItem(sale_id=sale.id, card=card, price_cents=price, cost_cents=cost)
            consigned_sales.share_price(item)
            items.append(item)
        ebay_group_orders.taken_out(session, card, line.order_number)
    session.add_all(items)
    session.flush()
    line.card_id, line.sale_item_id, line.match_method, line.review_reason = items[0].card_id, items[0].id, method, ""
    session.add_all(PayoutLineItem(payout_line_id=line.id, sale_item_id=item.id) for item in items[1:])


def _attach_pile(
    session: Session, payout: Payout, line: PayoutLine, sold: ebay_matching.FromPile, method: MatchMethod
) -> None:
    """Low-value cards sold by count. They leave the pile with the payout's entry (``_take_from_piles``)."""
    pile = check_pile(session, sold.pile_id)
    name = pile.name if pile else low_value_cards.POOL_DESCRIPTION
    left = low_value_cards.pool(session, pile_id=sold.pile_id)
    if payout.entry_id is None:  # another line of this file may have cards of the pile that didn't leave it yet
        for other in _pile_items(session, payout):
            if other.pile_id == sold.pile_id:
                left = low_value_cards.Pool(left.cards - other.count, left.cost_cents - other.cost_cents)
    if sold.count > left.cards:
        line.review_reason = REVIEW_PILE_SHORT.format(count=sold.count, pile=name, left=left.cards)
        return
    item = SalePileItem(
        description=name,
        count=sold.count,
        price_cents=line.item_cents,
        cost_cents=left.cost_of(sold.count),
        pile_id=sold.pile_id,
    )
    consigned_sales.share_pile_price(item, pile.consignment if pile else None)
    sale = _sale_of(session, payout, line)
    sale.pile_items.append(item)
    session.flush()
    line.pile_item_id, line.match_method, line.review_reason = item.id, method, ""


def _pile_items(session: Session, payout: Payout) -> list[SalePileItem]:
    return [session.get(SalePileItem, line.pile_item_id) for line in payout.lines if line.pile_item_id is not None]


def _take_from_piles(session: Session, user: User | None, payout: Payout) -> None:
    """The low-value cards leave their pile with the payout's entry. A draft that is made again brings them back first:
    the database deletes the move with its entry."""
    entry = session.get(JournalEntry, payout.entry_id)
    for item in _pile_items(session, payout):
        low_value_cards.sold_by_count(
            session,
            user,
            entry=entry,
            cards=item.count,
            cost_cents=item.cost_cents,
            note=entry.reference,
            pile_id=item.pile_id,
        )


def _sale_of(session: Session, payout: Payout, line: PayoutLine) -> Sale:
    """The sale of the line's order, which can have several lines."""
    sale = session.scalars(
        select(Sale).where(Sale.channel == payout.channel, Sale.order_number == line.order_number)
    ).first()
    if sale is None or not line.order_number:
        sale = Sale(
            channel=payout.channel,
            sale_date=payout.payout_date,
            order_number=line.order_number,
            buyer_state=line.buyer_state[:2].upper(),
            payment_method=payout.channel.value,
            shipping_cents=line.shipping_cents,
            notes=f"eBay collected tax {line.ebay_tax_cents} cents (stored, not booked)" if line.ebay_tax_cents else "",
        )
        session.add(sale)
        session.flush()
    return sale


def sold_items(session: Session, line: PayoutLine) -> list[SaleItem]:
    """Every card this line sold, or none while it has no card."""
    if line.sale_item_id is None:
        return []
    others = (
        select(SaleItem)
        .join(PayoutLineItem, PayoutLineItem.sale_item_id == SaleItem.id)
        .where(PayoutLineItem.payout_line_id == line.id)
        .order_by(SaleItem.id)
    )
    return [session.get(SaleItem, line.sale_item_id), *session.scalars(others)]


def _money_lines(session: Session, line: PayoutLine) -> tuple[list[LineInput], int]:
    """The entry lines for one payout line, and what is left of its net that no part explains."""
    platform = PLATFORMS[line.payout.channel]
    parts: list[tuple[str, int, str]] = []
    prices = _price_parts(session, line) if line.kind in (ORDER, REFUND) else []
    label = line.title or line.description or line.raw_type
    if line.kind in (ORDER, REFUND):
        parts.append((acct.EBAY_SHIPPING_INCOME, line.shipping_cents, label))
        parts += [(platform.fees, amount, name) for name, amount in json.loads(line.fees_json).items()]
        parts.append((acct.CHARITABLE_CONTRIBUTIONS, line.charity_cents, "Charity donation"))
    elif line.kind in platform.account_by_kind:
        detail = line.hold_reason or line.description or line.raw_type
        parts.append((platform.account_by_kind[line.kind], line.net_cents, f"{detail} {line.order_number}".strip()))
    elif line.kind == TRANSFER:
        return [], 0
    # Shipping and fees of a lot are for all its cards, so they name none of them.
    is_lot = len({card_id for _code, _cents, card_id in prices}) > 1
    card_id = line.card_id if line.kind in (ORDER, REFUND) and not is_lot else None
    inputs = [
        _signed(acct.account_id(session, code), cents, label, sold_id) for code, cents, sold_id in prices if cents
    ]
    inputs += [_signed(acct.account_id(session, code), amount, text, card_id) for code, amount, text in parts if amount]
    explained = sum(cents for _code, cents, _card_id in prices) + sum(amount for _code, amount, _text in parts)
    return inputs, line.net_cents - explained


def _price_parts(session: Session, line: PayoutLine) -> list[tuple[str, int, int | None]]:
    """Where the item price of an order or refund line goes, and for which card: 4000, unless the card is someone
    else's (#294). eBay's refund lines don't name the card, so a refund on such an order waits in 9000 for
    ``problems.return_received``."""
    if line.sale_item_id is not None:
        totals: dict[tuple[str, int], int] = defaultdict(int)
        for item in sold_items(session, line):
            for code, cents in consigned_sales.price_split(session, item):
                totals[code, item.card_id] += cents
        return [(code, cents, card_id) for (code, card_id), cents in totals.items()]
    if line.pile_item_id is not None:
        item = session.get(SalePileItem, line.pile_item_id)
        return [(code, cents, None) for code, cents in consigned_sales.price_split(session, item)]
    if line.kind == REFUND and consigned_sales.is_in_order(session, line.order_number):
        line.review_reason = REVIEW_CONSIGNED_REFUND
        return [(acct.CLEARING, line.item_cents, line.card_id)]
    return [(acct.SALE_OF_GOODS, line.item_cents, line.card_id)]


def _signed(account_id: int, money_in_cents: int, description: str, card_id: int | None = None) -> LineInput:
    """Money in is a credit to the income or cost account; money out is a debit."""
    if money_in_cents >= 0:
        return LineInput(account_id, credit_cents=money_in_cents, description=description, card_id=card_id)
    return LineInput(account_id, debit_cents=-money_in_cents, description=description, card_id=card_id)


def _cogs_lines(session: Session, payout: Payout) -> list[LineInput]:
    """B2 B: debit 5000 per card (card named), credit 1290, at the same moment as the sale."""
    cogs_id = acct.account_id(session, acct.COST_OF_GOODS_SOLD)
    inventory_id = acct.account_id(session, acct.CARD_INVENTORY)
    lines = []
    for line in payout.lines:
        costs: dict[Card, int] = defaultdict(int)
        for item in sold_items(session, line):
            costs[item.card] += item.cost_cents
        for card, cost in costs.items():
            if cost:
                lines += [
                    LineInput(cogs_id, debit_cents=cost, description=card.description, card_id=card.id),
                    LineInput(inventory_id, credit_cents=cost, description=card.description, card_id=card.id),
                ]
    for item in _pile_items(session, payout):
        if item.cost_cents:
            description = f"{item.count:,} x {item.description}"
            lines += [
                LineInput(cogs_id, debit_cents=item.cost_cents, description=description),
                LineInput(inventory_id, credit_cents=item.cost_cents, description=description),
            ]
    return lines


def _store_net_after_fees(session: Session, payout: Payout) -> None:
    """B2 C and B10 B: each order's labels are split across its cards in proportion to item price."""
    labels_by_order: dict[str, int] = defaultdict(int)
    for line in payout.lines:
        if line.kind == LABEL and line.order_number:
            labels_by_order[line.order_number] += line.net_cents
    order_lines: dict[str, list[PayoutLine]] = defaultdict(list)
    for line in payout.lines:
        if _is_placed(line):
            order_lines[line.order_number].append(line)
    for order_number, lines in order_lines.items():
        label_shares = split_proportional(labels_by_order.get(order_number, 0), [line.item_cents for line in lines])
        for line, label_share in zip(lines, label_shares, strict=True):
            fees = sum(json.loads(line.fees_json).values())
            items = sold_items(session, line)
            if line.pile_item_id is not None:
                items = [session.get(SalePileItem, line.pile_item_id)]
            net = line.item_cents + line.shipping_cents + fees + label_share
            for item, share in zip(items, split_proportional(net, [item.price_cents for item in items]), strict=True):
                item.net_after_fees_cents = share


def _failed_checks(session: Session, payout: Payout) -> list[str]:
    failures = []
    if payout.file_amount_cents is not None and payout.file_amount_cents != payout.net_cents:
        failures.append(CHECK_FILE_TOTAL.format(lines=payout.net_cents, file=payout.file_amount_cents))
    unmatched = [
        line
        for line in payout.lines
        if line.kind == ORDER and not _is_placed(line) and not _is_cancelled_double_sale(session, line)
    ]
    if unmatched:
        failures.append(CHECK_UNMATCHED.format(count=len(unmatched)))
    return failures


def _draft(
    session: Session, user: User | None, payout: Payout, reference: str, source: EntrySource, lines: list[LineInput]
) -> JournalEntry:
    return ledger.create_draft(
        session,
        user,
        entry_date=payout.deposit_date,
        reference=reference.format(platform=PLATFORMS[payout.channel].name, ref=payout.payout_ref),
        source=source,
        channel=payout.channel,
        lines=lines,
    )


def _post_both(session: Session, user: User | None, payout: Payout) -> None:
    for entry in _entries(session, payout):
        ledger.post_entry(session, user, entry)
    payout.status = PayoutStatus.POSTED
    session.flush()
    orders = [(payout.channel, line.order_number) for line in payout.lines if line.kind in (ORDER, REFUND)]
    order_refunds.put_on_sales(session, orders)


def _entries(session: Session, payout: Payout) -> list[JournalEntry]:
    return [session.get(JournalEntry, each) for each in (payout.entry_id, payout.cogs_entry_id) if each is not None]


def _delete_draft_entries(session: Session, user: User | None, payout: Payout) -> None:
    entry_ids = [entry_id for entry_id in (payout.entry_id, payout.cogs_entry_id) if entry_id]
    payout.entry_id = payout.cogs_entry_id = None
    session.flush()
    for entry_id in entry_ids:
        entry = session.get(JournalEntry, entry_id)
        if entry.status == EntryStatus.DRAFT:
            ledger.delete_draft(session, user, entry)


def _require_draft(payout: Payout) -> None:
    if payout.status != PayoutStatus.DRAFT:
        raise BookkeepingError(f"Payout {payout.payout_ref} is already {payout.status.value}.")


def _words(text: str) -> set[str]:
    return {word for word in re.findall(r"[a-z0-9]+", text.lower()) if len(word) > 1}
