"""Fetch payouts from eBay (Finances API) and book them like a dropped payout file (#229).

eBay's answers are written out as the same CSV Seller Hub makes, and that goes through the one import: the same
duplicate refusal, checks, matching and approval. So a payout that comes both ways is booked once. Nothing is
guessed: what doesn't add up (an unknown fee, a part refund) is left over on its line, and the import holds it in
9000 for Jesse. A buyer's name, address and username are never read into the file, only the state.

A person can press the button, and CARDLOT looks by itself about once an hour (``bring_in_new``). What comes in by
itself is a draft: only Jesse posts it.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import us_time
from ..ebay import CONNECTION_FAILED, SCOPE_ORDERS, SCOPE_PAYOUTS, SIGN_IN_AGAIN, SLOW_DOWN, EbayClient, EbayError
from ..errors import BookkeepingError
from ..imports import ebay_payout
from ..models import Channel, Payout, User
from ..money import fmt, to_cents
from ..permissions import Permission, require
from . import ebay_account, ebay_health, ebay_payouts, notifications, uploads

DAYS_BACK = 45
HTTP_SERVER_ERROR = 500
NOT_CONNECTED = "eBay is not connected yet. Drop the payout file instead: Seller Hub › Payments › Reports."
SIGN_IN_FOR_PAYOUTS = (
    "eBay hasn't allowed CARDLOT to read payouts yet: connect eBay again. Until then, drop the payout file "
    "(Seller Hub › Payments › Reports)."
)

FEE_NAMES = {
    "FINAL_VALUE_FEE_FIXED_PER_ORDER": "Final Value Fee - fixed",
    "FINAL_VALUE_FEE": "Final Value Fee - variable",
    "REGULATORY_OPERATING_FEE": "Regulatory operating fee",
    "HIGH_ITEM_NOT_AS_DESCRIBED_FEE": 'Very high "item not as described" fee',
    "BELOW_STANDARD_FEE": "Below standard performance fee",
    "INTERNATIONAL_FEE": "International fee",
    "DEPOSIT_PROCESSING_FEE": "Deposit processing fee",
    **ebay_payout.EXTRA_FEES,
}
TYPE_NAMES = {
    "SALE": "Order",
    "REFUND": "Refund",
    "CREDIT": "Adjustment",
    "DISPUTE": "Payment dispute",
    "SHIPPING_LABEL": "Shipping label",
    "TRANSFER": "Transfer",
    "NON_SALE_CHARGE": "Other fee",
    "ADJUSTMENT": "Adjustment",
    "PURCHASE": "Purchase",
}


@dataclass
class Fetched:
    added: list[Payout] = field(default_factory=list)
    already_booked: int = 0
    problems: list[str] = field(default_factory=list)


def fetch_payouts(session: Session, ebay: EbayClient | None, user: User, files_dir: Path | None) -> Fetched:
    """Every payout eBay has sent in the last DAYS_BACK days that isn't booked yet. One that is refused says why and
    doesn't stop the others."""
    require(user, "import payouts", Permission.KEEP_BOOKS)
    if ebay is None or ebay_account.connection(session, ebay) is None:
        raise BookkeepingError(NOT_CONNECTED)

    def book(data: bytes, name: str) -> list[Payout]:
        return uploads.import_upload(session, user, data, name, files_dir, expected_kind="ebay_payout").payouts

    found = _fetch(session, ebay, datetime.now(UTC) - timedelta(days=DAYS_BACK), book)
    ebay_health.payouts_came(session)
    return found


def bring_in_new(session: Session, ebay: EbayClient, files_dir: Path | None) -> None:
    """The regular look, without a person: every payout not booked yet comes in as a draft, also those missed while eBay
    couldn't be reached. It starts at the first eBay payout someone brought in, so that connecting eBay never fills the
    books with payouts from before CARDLOT kept them."""
    first = session.scalar(select(func.min(Payout.payout_date)).where(Payout.channel == Channel.EBAY))
    if first is None:
        return

    def book(data: bytes, name: str) -> list[Payout]:
        stored_name = uploads.stored_name_for(name)
        payouts = ebay_payouts.import_ebay_file(session, None, data, stored_name, by_itself=True)
        uploads.keep_copy(data, stored_name, files_dir)
        return payouts

    found = _fetch(session, ebay, max(_start_of(first), _missed_since(session)), book, by_itself=True)
    ebay_health.payouts_came(session)
    for payout in found.added:
        needs_a_look = bool(payout.failed_checks) or any(line.review_reason for line in payout.lines)
        notifications.ebay_payout_came_in(session, payout.payout_ref, payout.net_cents, needs_a_look)
    for problem in found.problems:
        notifications.ebay_payout_refused(session, problem)


def _start_of(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=UTC)


def _missed_since(session: Session) -> datetime:
    """DAYS_BACK, or further when payouts haven't come in for longer than that."""
    usual, last = datetime.now(UTC) - timedelta(days=DAYS_BACK), ebay_health.payouts_last_came(session)
    return min(usual, last) if last else usual


def _fetch(
    session: Session,
    ebay: EbayClient,
    since: datetime,
    book: Callable[[bytes, str], list[Payout]],
    *,
    by_itself: bool = False,
) -> Fetched:
    """Everything is read from eBay before the first payout is booked, so that a slow answer never keeps others waiting
    for the database. ``by_itself``: when eBay stops answering halfway, the whole look counts as failed and is done
    again an hour later. A person at the button gets what did come in."""
    try:
        token = ebay.seller_token(ebay_account.refresh_token(session, ebay), (SCOPE_PAYOUTS, SCOPE_ORDERS))
    except EbayError as error:
        if error.code in ("invalid_scope", SIGN_IN_AGAIN):
            raise BookkeepingError(SIGN_IN_FOR_PAYOUTS) from error
        raise
    sent = ebay.payouts(token, since)
    booked = set(session.scalars(select(Payout.payout_ref).where(Payout.channel == Channel.EBAY)))
    found = Fetched()
    files: list[tuple[str, bytes]] = []
    for payout in sorted(sent, key=lambda p: p["payoutDate"]):
        ref = payout["payoutId"]
        if ref in booked:
            found.already_booked += 1
            continue
        try:
            files.append((ref, as_file(ebay, token, payout)))
        except BookkeepingError as problem:
            if by_itself and _ebay_is_away(problem):
                raise
            found.problems.append(f"Payout {ref}: {problem}")
    for ref, data in files:
        try:
            with session.begin_nested():
                booked_now = book(data, f"ebay-payout-{ref}.csv")
        except BookkeepingError as problem:
            found.problems.append(f"Payout {ref}: {problem}")
        else:
            found.added += booked_now
    return found


def _ebay_is_away(problem: Exception) -> bool:
    """eBay itself isn't answering, unlike a refusal of one payout, which must not hold up the others."""
    if not isinstance(problem, EbayError):
        return False
    return problem.code in (CONNECTION_FAILED, SLOW_DOWN, SIGN_IN_AGAIN) or problem.status >= HTTP_SERVER_ERROR


def as_file(ebay: EbayClient, token: str, payout: dict[str, Any]) -> bytes:
    """One payout as the CSV eBay's Seller Hub would give."""
    ref, sent_on = payout["payoutId"], _day(payout["payoutDate"])
    rows: list[dict[str, str]] = []
    for transaction in ebay.payout_transactions(token, ref):
        rows += _rows(ebay, token, transaction)
    for row in rows:
        row["payout_date"], row["payout_id"] = sent_on, ref
    columns = list(ebay_payout.DEFAULT_MAP)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Amount", f"{fmt(_cents(payout.get('amount'))).replace(',', '')} USD"])
    writer.writerow([ebay_payout.DEFAULT_MAP[name] for name in columns] + ebay_payout.FEE_COLUMNS)
    for row in rows:
        writer.writerow(
            [row.get(name, "--") for name in columns] + [row.get(fee, "--") for fee in ebay_payout.FEE_COLUMNS]
        )
    return out.getvalue().encode()


def _rows(ebay: EbayClient, token: str, transaction: dict[str, Any]) -> list[dict[str, str]]:
    kind = transaction.get("transactionType", "")
    sign = -1 if transaction.get("bookingEntry") == "DEBIT" else 1
    net = sign * _cents(transaction.get("amount"))
    common = {
        "date": _day(transaction.get("transactionDate", "")),
        "type": TYPE_NAMES.get(kind, kind or "Unknown"),
        "order_number": transaction.get("orderId", ""),
        "description": transaction.get("transactionMemo") or transaction.get("feeType", ""),
        "reference_id": transaction.get("transactionId", ""),
    }
    if kind not in ("SALE", "REFUND") or not transaction.get("orderId"):
        return [{**common, "net": _money(net), "gross": _money(net)}]
    order = ebay.order(token, transaction["orderId"])
    lines = order.get("lineItems", [])
    fees_by_line = {line.get("lineItemId"): line for line in transaction.get("orderLineItems", [])}
    common["buyer_state"] = _state(order)
    rows = [_line_row(common, line, fees_by_line.get(line.get("lineItemId"), {}), sign) for line in lines]
    if not rows:
        return [{**common, "net": _money(net), "gross": _money(net)}]
    if kind == "REFUND":
        _refund_amounts(rows, net)
    # Whatever eBay's total doesn't agree with stays on the last line, where the import flags it.
    explained = sum(to_cents(row["net"]) for row in rows)
    rows[-1]["net"] = _money(to_cents(rows[-1]["net"]) + net - explained)
    rows[0]["ebay_tax"] = _money(_cents(transaction.get("eBayCollectedTaxAmount")))
    return rows


def _line_row(common: dict[str, str], line: dict[str, Any], charged: dict[str, Any], sign: int) -> dict[str, str]:
    """One card of an order. A sale takes eBay's fees off; a refund gives them back."""
    item = sign * _cents(line.get("discountedLineItemCost") or line.get("lineItemCost"))
    shipping = sign * _cents((line.get("deliveryCost") or {}).get("shippingCost"))
    fees: dict[str, int] = {}
    unknown = 0
    for fee in charged.get("marketplaceFees", []):
        amount = -sign * _cents(fee.get("amount"))
        name = FEE_NAMES.get(fee.get("feeType", ""))
        if name:
            fees[name] = fees.get(name, 0) + amount
        else:
            unknown += amount
    charity = -sign * sum(_cents(donation.get("amount")) for donation in charged.get("donations", []))
    return {
        **common,
        "item_id": line.get("legacyItemId", ""),
        "title": line.get("title", ""),
        "custom_label": line.get("sku", ""),
        "quantity": str(line.get("quantity", 1)),
        "item_subtotal": _money(item),
        "shipping": _money(shipping),
        "charity": _money(charity),
        "gross": _money(item + shipping),
        "net": _money(item + shipping + sum(fees.values()) + charity + unknown),
        **{name: _money(amount) for name, amount in fees.items()},
    }


def _refund_amounts(rows: list[dict[str, str]], net: int) -> None:
    """eBay doesn't say how a part refund splits between the card and shipping, so only a whole one is split."""
    if sum(to_cents(row["net"]) for row in rows) == net:
        return
    for row in rows:
        for key in ["item_subtotal", "shipping", "charity", "gross", "net", *ebay_payout.FEE_COLUMNS]:
            if key in row:
                row[key] = _money(0)


def _state(order: dict[str, Any]) -> str:
    for step in order.get("fulfillmentStartInstructions", []):
        address = ((step.get("shippingStep") or {}).get("shipTo") or {}).get("contactAddress") or {}
        if address.get("stateOrProvince"):
            return address["stateOrProvince"]
    return ""


def _cents(amount: dict[str, Any] | None) -> int:
    """An eBay Amount, without its sign: ``bookingEntry`` says which way the money went."""
    return abs(to_cents((amount or {}).get("value") or "0"))


def _money(cents: int) -> str:
    return fmt(cents).replace(",", "")


def _day(moment: str) -> str:
    """The day in Pacific time, taken to be what eBay US writes in its own payout file; not yet checked against one."""
    if not moment:
        return "--"
    when = datetime.fromisoformat(moment.replace("Z", "+00:00"))
    return f"{us_time.local(us_time.PACIFIC, when):%b %d, %Y}"
