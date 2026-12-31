"""PayPal's Activity Download, CSV (#145). The issue lists the layout and where each fact about it comes from.

    "Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net",...,"Transaction ID",...,"Balance"
    "01/05/2027","09:00:00","EST","Sample Buyer","Express Checkout Payment","Completed","USD","50.00",...

Net = Gross + Fee: the fee is negative on a payment we receive. Balance is the running balance after the row.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from ..errors import ImportRefused
from ..money import dollars
from .common import parse_date
from .wallet import LineRole, SheetRow, WalletRow, WalletStatement, header_row, read_rows, require_own_ids, words

MARKER_COLUMN = "Gross"
REQUIRED = ("Date", "Type", "Status", "Currency", "Gross", "Fee", "Net", "Transaction ID", "Balance Impact")
US_DATE = ("%m/%d/%Y",)
OUR_CURRENCY = "USD"

COMPLETED = "completed"
NO_MONEY_YET = {"pending", "denied", "declined", "canceled", "cancelled", "expired", "voided", "failed", "unclaimed"}
MEMO = "memo"
IMPACT_SIGNS = {"credit": 1, "debit": -1, MEMO: 0}

PAYMENTS = {"express checkout payment", "mobile payment", "general payment"}
MONEY_BACK = {"payment refund", "payment reversal", "chargeback"}
WITHDRAWALS = {"general withdrawal", "general withdrawal - bank account"}
FROM_BANK = "bank deposit to pp account"
FROM_CARD = "general card deposit"
HOLDS = {"account hold for open authorization", "general account hold", "reversal of general account hold"}


@dataclass
class _Row:
    sheet: SheetRow
    day: date
    kind: str
    status: str
    currency: str
    gross: int
    fee: int
    net: int
    transaction_id: str
    is_memo: bool
    balance: int | None
    # Whether the balance after this row shows that its money moved. None: the file doesn't tell.
    moved: bool | None = None


def looks_like(text: str) -> bool:
    return header_row(text, MARKER_COLUMN) >= 0


def parse(text: str) -> WalletStatement:
    rows = [_read(sheet) for sheet in read_rows(text, MARKER_COLUMN, REQUIRED, "PayPal statement")]
    if not rows:
        raise ImportRefused("The PayPal statement has no lines. Nothing was imported.")
    rows = _oldest_first(rows)
    statement = WalletStatement()
    coming_in = []
    for row in rows:
        reason = _left_out_because(row)
        if reason:
            statement.left_out[reason] += 1
        else:
            coming_in.append(row)
    released = _holds_that_cancel_out(coming_in)
    held_cents = 0
    for row in coming_in:
        line = _line(row)
        if row.transaction_id in released:
            line.cancels, line.flag = released[row.transaction_id], "A hold or its release: nothing was bought or sold."
            held_cents += row.net if row.currency == OUR_CURRENCY else 0
        if line.balance_cents is not None:
            line.balance_cents -= held_cents  # as if the hold had never been there, like the lines that come in
        statement.rows.append(line)
    require_own_ids(statement.rows)
    return statement


def _read(sheet: SheetRow) -> _Row:
    impact = sheet.text("Balance Impact").lower()
    if impact not in IMPACT_SIGNS:
        raise sheet.refuse(f"'{sheet.text('Balance Impact')}' in Balance Impact is not Credit, Debit or Memo")
    try:
        day = parse_date(sheet.text("Date"), US_DATE)
    except ImportRefused as error:
        raise sheet.refuse(f"'{sheet.text('Date')}' is not a date like 01/31/2027") from error
    if day is None:
        raise sheet.refuse("there is no date")
    gross, fee, net = (sheet.cents(column) for column in ("Gross", "Fee", "Net"))
    if gross + fee != net:
        raise sheet.refuse(f"Gross {dollars(gross)} and Fee {dollars(fee)} don't add up to Net {dollars(net)}")
    if impact != MEMO and net * IMPACT_SIGNS[impact] < 0:
        raise sheet.refuse(f"Net is {dollars(net)}, but Balance Impact says {sheet.text('Balance Impact')}")
    return _Row(
        sheet=sheet,
        day=day,
        kind=" ".join(sheet.text("Type").lower().split()),
        status=sheet.text("Status").lower(),
        currency=sheet.text("Currency").upper(),
        gross=gross,
        fee=fee,
        net=net,
        transaction_id=sheet.text("Transaction ID"),
        is_memo=impact == MEMO,
        balance=sheet.cents("Balance") if sheet.text("Balance") else None,
    )


def _oldest_first(rows: list[_Row]) -> list[_Row]:
    """The rows in the order in which each balance follows from the one before. PayPal's own order differs between
    downloads, and rows of the same second don't say which came first."""
    newest_first = rows[0].day > rows[-1].day
    likely, other = (rows[::-1], rows) if newest_first else (rows, rows[::-1])
    problem = _follow_balances(likely)
    if problem is None:
        return likely
    if _follow_balances(other) is None:
        return other
    raise problem


def _follow_balances(rows: Sequence[_Row]) -> ImportRefused | None:
    """Each currency has a balance of its own. Fills in ``moved``; answers what is wrong at the first broken row."""
    last: dict[str, int] = {}
    for row in rows:
        before = last.get(row.currency)
        moves = 0 if row.is_memo else row.net
        row.moved = None
        if before is None or row.balance is None:
            if row.balance is None and before is not None and row.status == COMPLETED:
                last[row.currency] = before + moves
        elif row.balance == before + moves:
            row.moved = moves != 0
        elif row.balance == before and row.status != COMPLETED:
            row.moved = False
        else:
            return row.sheet.refuse(
                f"the balance is {dollars(row.balance)}, but the row before and this one's amount lead to "
                f"{dollars(before + moves)}. A row may be missing: download all transactions"
            )
        if row.balance is not None:
            last[row.currency] = row.balance
    return None


def _left_out_because(row: _Row) -> str:
    """Why a row isn't money (yet). A row PayPal calls "Refunded" did move money, so it comes in, flagged."""
    if row.is_memo:
        return row.sheet.text("Status") if row.status != COMPLETED else "Memo"
    if row.status == COMPLETED or row.moved:
        return ""
    if row.moved is False or row.status in NO_MONEY_YET:
        return row.sheet.text("Status")
    return ""


def _holds_that_cancel_out(rows: Sequence[_Row]) -> dict[str, str]:
    """Each hold and release that belong together, by transaction ID, both ways. Only when PayPal's reference links
    them: two holds of the same amount can be for different things."""
    holds = {row.transaction_id: row for row in rows if row.kind in HOLDS and row.transaction_id}
    pairs: dict[str, str] = {}
    for release in holds.values():
        hold = holds.get(release.sheet.text("Reference Txn ID"))
        if hold is None or hold is release or {hold.transaction_id, release.transaction_id} & pairs.keys():
            continue
        if hold.currency == release.currency and hold.net + release.net == 0:
            pairs[hold.transaction_id] = release.transaction_id
            pairs[release.transaction_id] = hold.transaction_id
    return pairs


def _line(row: _Row) -> WalletRow:
    sheet = row.sheet
    description = words(
        sheet.text("Type"), sheet.text("Name"), sheet.text("Item Title") or sheet.text("Subject") or sheet.text("Note")
    )
    role, flag = _what_it_is(row)
    line = WalletRow(
        row_number=sheet.number,
        transaction_id=row.transaction_id,
        date=row.day,
        description=description,
        gross_cents=row.gross,
        fee_cents=row.fee,
        balance_cents=row.balance,
        role=role,
        flag=flag,
    )
    if row.currency != OUR_CURRENCY:
        line.is_foreign = True
        line.gross_cents = line.fee_cents = 0
        line.balance_cents, line.role = None, LineRole.PAYMENT
        line.description = words(f"{sheet.text('Net')} {row.currency or 'without a currency'}", description)
        line.flag = f"This is in {row.currency or 'an unknown currency'}, not dollars, so it can't be booked as it is."
    return line


def _what_it_is(row: _Row) -> tuple[LineRole, str]:
    """The role of a row's line, and why a person must check it. Nothing is guessed: what isn't known is flagged."""
    if row.status != COMPLETED:
        return LineRole.PAYMENT, f"PayPal's status for this is '{row.sheet.text('Status')}', not Completed."
    if row.kind in PAYMENTS:
        return LineRole.PAYMENT, ""
    if row.kind in WITHDRAWALS and row.gross < 0 or row.kind == FROM_BANK and row.gross > 0:
        return LineRole.TRANSFER, ""
    if row.kind in WITHDRAWALS or row.kind == FROM_BANK:
        return LineRole.PAYMENT, f"The money goes the other way than usual for '{row.sheet.text('Type')}'."
    if row.kind in MONEY_BACK:
        return LineRole.PAYMENT, "Money given back or taken back. Find the sale or purchase it belongs to first."
    if row.kind == FROM_CARD:
        return LineRole.PAYMENT, "PayPal charged a card for this. Check whose card it was before booking it."
    if row.kind in HOLDS:
        return LineRole.PAYMENT, "Money PayPal holds or gave free, without the other half in this file."
    return LineRole.PAYMENT, f"CARDLOT doesn't know the PayPal type '{row.sheet.text('Type')}'."
