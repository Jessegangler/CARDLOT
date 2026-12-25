"""eBay payouts, from the dropped CSV to posted sales, fees, labels and cost of goods (flowchart B2).

Steps: parse the file -> refuse duplicates -> store every row as a payout line -> match order lines to cards
(Custom Label = serial, then eBay Item ID) -> build the payout entry and the COGS entry as Drafts -> run the
checks -> post both on their own when everything passes and the importer is the approver. Anything else waits
on Jesse's review list. Never guessed: a line the app cannot place goes to 9000 Clearing, flagged.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, ImportRefused
from ..imports import ebay_payout
from ..models import (
    Card,
    Channel,
    DoubleSale,
    EntrySource,
    EntryStatus,
    JournalEntry,
    MatchMethod,
    Payout,
    PayoutLine,
    PayoutLineItem,
    PayoutStatus,
    Sale,
    SaleItem,
    User,
)
from ..money import split_even, split_proportional
from ..permissions import Permission, may, require
from . import accounts as acct
from . import consigned_sales, ebay_group_orders, ledger
from .cards import SELLABLE_STATUSES, take_one_sold
from .ledger import LineInput

# B7 D: the deposit lands one day after eBay's payout date; entries are dated then (B10 A, cash basis).
DEPOSIT_LAG = timedelta(days=1)
PAYOUT_REFERENCE = "eBay Payout {ref}"
COGS_REFERENCE = "COGS - eBay payout {ref}"
REVIEW_CONSIGNED_REFUND = (
    "This order has a card that belongs to someone else. The refund is held in 9000 until you say in Returns whether "
    "the card came back."
)
MAX_TITLE_SUGGESTIONS = 5

ORDER, LABEL, REFUND, HOLD, FEE, PURCHASE, TRANSFER = "order", "label", "refund", "hold", "fee", "purchase", "transfer"

# B2 D: where each money part of a line goes. Positive money in is a credit, money out a debit.
ACCOUNT_BY_KIND = {LABEL: acct.SHIPPING_AND_POSTAGE, HOLD: acct.EBAY_HOLDS, FEE: acct.EBAY_FEES}

CHECK_FILE_TOTAL = "Lines do not add up to the file's payout amount ({lines} vs {file} cents)."
CHECK_UNMATCHED = "{count} order line(s) have no card yet."
REVIEW_SEVERAL = (
    "This order sold {count} cards at once, but only {here} of {serial} {is_are} here. Pick the group they came from, "
    "or correct its count first."
)
REVIEW_NO_CARD = "No card with this Custom Label or Item ID: pick the card."
REVIEW_PURCHASE = "eBay purchase paid from eBay funds: record it as a purchase (B1). Held in 9000."
REVIEW_UNKNOWN = "Unknown line type '{raw}': held in 9000 for the approver."
REVIEW_RESIDUAL = "Line parts do not add up to its net amount: {cents} cents held in 9000."


def import_ebay_file(
    session: Session,
    user: User | None,
    data: bytes | str,
    file_name: str = "",
    only_payout: str | None = None,
    by_itself: bool = False,
) -> list[Payout]:
    """Import every payout in the file, or only the one named, all or nothing. Raises ImportRefused with the reason.
    ``by_itself``: CARDLOT fetched it without a person (#229). Then it always stays a draft for Jesse."""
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
    in_xero = _payouts_in_xero_history(session, list(rows_by_payout))
    if in_xero:
        raise ImportRefused(f"Payout {', '.join(in_xero)} is already in the Xero history. Nothing was imported.")
    payouts = []
    for ref, rows in rows_by_payout.items():
        payout = _create_payout(session, ref, rows, parsed.file_amount if single_payout else None, file_name)
        for line in payout.lines:
            _auto_match(session, payout, line)
        rebuild_entries(session, user, payout)
        payouts.append(payout)
    return payouts


def payout_refs(data: bytes | str) -> list[str]:
    """The payouts a file holds. Raises ImportRefused when it holds none, or rows that belong to no payout."""
    return list(_group_rows_by_payout(ebay_payout.parse(data)))


def match_line(session: Session, user: User | None, payout: Payout, line_id: int, card_id: int) -> Payout:
    """Jesse picks the card for an unmatched order line (review list), then the entries are rebuilt."""
    require(user, "match payout lines", Permission.KEEP_BOOKS)
    _require_draft(payout)
    line = next((line for line in payout.lines if line.id == line_id), None)
    if line is None or line.kind != ORDER or line.card_id is not None:
        raise BookkeepingError(f"Line {line_id} is not an unmatched order line of this payout.")
    card = session.get(Card, card_id)
    if card is None:
        raise BookkeepingError(f"Card {card_id} does not exist.")
    _attach_card(session, payout, line, card, MatchMethod.MANUAL)
    if line.card_id is None:
        raise BookkeepingError(line.review_reason)
    ebay_group_orders.cancelled(session, line.order_number)  # they may wait in the group it was taken for before
    return rebuild_entries(session, user, payout)


def approve_payout(session: Session, user: User | None, payout: Payout) -> Payout:
    """Jesse posts both entries together (never apart, B11 A). Lines held in 9000 stay flagged for month end."""
    require(user, "approve payouts", Permission.POST)
    _require_draft(payout)
    if payout.failed_checks:
        raise BookkeepingError(f"Fix the failed checks first: {payout.failed_checks}")
    _post_both(session, user, payout)
    return payout


def is_waiting_payout_entry(session: Session, entry: JournalEntry) -> bool:
    """One of the two entries of a payout that isn't approved yet."""
    waiting = select(Payout.id).where(
        or_(Payout.entry_id == entry.id, Payout.cogs_entry_id == entry.id), Payout.status == PayoutStatus.DRAFT
    )
    return session.scalars(waiting).first() is not None


def title_suggestions(session: Session, line: PayoutLine) -> list[Card]:
    """B2 A, third way: cards for sale whose description shares the most words with the eBay title."""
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


def _payouts_in_xero_history(session: Session, refs: list[str]) -> list[str]:
    """B10 D: payouts booked in Xero before go-live come in with the history; never book them twice."""
    references = session.scalars(
        select(JournalEntry.reference).where(JournalEntry.source == EntrySource.XERO_HISTORY)
    ).all()
    tokens = {token for reference in references for token in re.findall(r"[A-Za-z0-9-]+", reference or "")}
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
    card, method = None, None
    if line.custom_label:
        card, method = (
            session.scalars(select(Card).where(Card.serial == line.custom_label)).first(),
            MatchMethod.CUSTOM_LABEL,
        )
    if card is None and line.item_id:
        card, method = (
            session.scalars(select(Card).where(Card.ebay_item_id == line.item_id)).first(),
            MatchMethod.ITEM_ID,
        )
    if card is None:
        line.review_reason = REVIEW_NO_CARD
        return
    _attach_card(session, payout, line, card, method)


def _attach_card(session: Session, payout: Payout, line: PayoutLine, card: Card, method: MatchMethod) -> None:
    """Mark the card sold on eBay and record the sale. B2 B check 4: a card already sold is refused. A line for several
    of the same card takes that many out of the group, each with its share of the price and the cost (#476)."""
    if card.status not in SELLABLE_STATUSES:
        line.review_reason = f"Card {card.serial} is already {card.status.value}: it cannot be sold twice."
        return
    count = line.quantity or 1
    if card.group_count < count:
        line.review_reason = REVIEW_SEVERAL.format(
            count=count, here=card.group_count, serial=card.serial, is_are="is" if card.group_count == 1 else "are"
        )
        return
    sale = session.scalars(
        select(Sale).where(Sale.channel == Channel.EBAY, Sale.order_number == line.order_number)
    ).first()
    if sale is None or not line.order_number:
        sale = Sale(
            channel=Channel.EBAY,
            sale_date=payout.payout_date,
            order_number=line.order_number,
            buyer_state=line.buyer_state[:2].upper(),
            payment_method="ebay",
            shipping_cents=line.shipping_cents,
            notes=f"eBay collected tax {line.ebay_tax_cents} cents (stored, not booked)",
        )
        session.add(sale)
        session.flush()
    items = []
    for price in split_even(line.item_cents, count):
        cost = take_one_sold(card, Channel.EBAY)
        item = SaleItem(sale_id=sale.id, card=card, price_cents=price, cost_cents=cost)
        consigned_sales.share_price(item)
        items.append(item)
    session.add_all(items)
    session.flush()
    line.card_id, line.sale_item_id, line.match_method, line.review_reason = card.id, items[0].id, method, ""
    session.add_all(PayoutLineItem(payout_line_id=line.id, sale_item_id=item.id) for item in items[1:])
    ebay_group_orders.taken_out(session, card, line.order_number)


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
    parts: list[tuple[str, int, str]] = []
    label = line.title or line.description or line.raw_type
    if line.kind in (ORDER, REFUND):
        parts += [(code, cents, label) for code, cents in _price_parts(session, line)]
        parts.append((acct.EBAY_SHIPPING_INCOME, line.shipping_cents, label))
        parts += [(acct.EBAY_FEES, amount, name) for name, amount in json.loads(line.fees_json).items()]
        parts.append((acct.CHARITABLE_CONTRIBUTIONS, line.charity_cents, "Charity donation"))
    elif line.kind in ACCOUNT_BY_KIND:
        detail = line.hold_reason or line.description or line.raw_type
        parts.append((ACCOUNT_BY_KIND[line.kind], line.net_cents, f"{detail} {line.order_number}".strip()))
    elif line.kind == TRANSFER:
        return [], 0
    card_id = line.card_id if line.kind in (ORDER, REFUND) else None
    inputs = [_signed(acct.account_id(session, code), amount, text, card_id) for code, amount, text in parts if amount]
    return inputs, line.net_cents - sum(amount for _code, amount, _text in parts)


def _price_parts(session: Session, line: PayoutLine) -> list[tuple[str, int]]:
    """Where the item price of an order or refund line goes: 4000, unless the card is someone else's (#294). eBay's
    refund lines don't name the card, so a refund on such an order waits in 9000 for ``problems.return_received``."""
    if line.sale_item_id is not None:
        totals: dict[str, int] = defaultdict(int)
        for item in sold_items(session, line):
            for code, cents in consigned_sales.price_split(session, item):
                totals[code] += cents
        return list(totals.items())
    if line.kind == REFUND and consigned_sales.is_in_order(session, line.order_number):
        line.review_reason = REVIEW_CONSIGNED_REFUND
        return [(acct.CLEARING, line.item_cents)]
    return [(acct.SALE_OF_GOODS, line.item_cents)]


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
    return lines


def _store_net_after_fees(session: Session, payout: Payout) -> None:
    """B2 C and B10 B: each order's labels are split across its cards in proportion to item price."""
    labels_by_order: dict[str, int] = defaultdict(int)
    for line in payout.lines:
        if line.kind == LABEL and line.order_number:
            labels_by_order[line.order_number] += line.net_cents
    order_lines: dict[str, list[PayoutLine]] = defaultdict(list)
    for line in payout.lines:
        if line.sale_item_id is not None:
            order_lines[line.order_number].append(line)
    for order_number, lines in order_lines.items():
        label_shares = split_proportional(labels_by_order.get(order_number, 0), [line.item_cents for line in lines])
        for line, label_share in zip(lines, label_shares, strict=True):
            fees = sum(json.loads(line.fees_json).values())
            items = sold_items(session, line)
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
        if line.kind == ORDER and line.card_id is None and not _is_cancelled_double_sale(session, line)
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
        reference=reference.format(ref=payout.payout_ref),
        source=source,
        channel=Channel.EBAY,
        lines=lines,
    )


def _post_both(session: Session, user: User | None, payout: Payout) -> None:
    for entry_id in (payout.entry_id, payout.cogs_entry_id):
        if entry_id is not None:
            ledger.post_entry(session, user, session.get(JournalEntry, entry_id))
    payout.status = PayoutStatus.POSTED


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
