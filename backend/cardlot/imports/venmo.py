"""Venmo's monthly statement of a business profile, CSV (#145). The issue lists the layout and where each fact about it
comes from.

The columns change places between files, title lines can stand above the header, and dates are in UTC. Rows without a
transaction ID hold the balance the month began and ended with, or the disclaimer.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime

from .. import us_time
from ..errors import ImportRefused
from ..money import dollars
from .common import csv_rows
from .wallet import (
    HEADER_WITHIN_ROWS,
    LineRole,
    SheetRow,
    WalletRow,
    WalletStatement,
    header_row,
    read_rows,
    require_own_ids,
    words,
)

MARKER_COLUMN = "Amount (total)"
REQUIRED = (
    *("Transaction ID", "Date", "Time (UTC)", "Type", "Status"),
    *("Amount (total)", "Amount (net)", "Amount (fee)"),
)
PERSONAL_HEADER = ["", "ID", "Datetime"]
VENMO_TIME = "%m/%d/%Y %H:%M:%S"

PAYMENTS = {"payment", "charge", "merchant transaction"}
TRANSFER_TO_BANK = "standard transfer"
COMPLETE, ISSUED = "complete", "issued"  # a payment that went through, a transfer that did
VENMO_BALANCE = "venmo balance"


@dataclass
class _Row:
    sheet: SheetRow
    at: datetime
    kind: str
    status: str
    total: int
    fee: int  # negative when it was kept
    has_odd_figures: bool  # money we sent with a fee or net of its own, which Venmo doesn't explain


def looks_like(text: str) -> bool:
    return header_row(text, MARKER_COLUMN) >= 0


def refuse_personal(text: str) -> None:
    for row in csv_rows(text.lstrip("\ufeff"))[:HEADER_WITHIN_ROWS]:
        if [cell.strip() for cell in row[: len(PERSONAL_HEADER)]] == PERSONAL_HEADER:
            raise ImportRefused(
                "This is a personal Venmo statement. Only the business profile's statement belongs in the books. "
                "Nothing was imported."
            )


def parse(text: str, clock: int) -> WalletStatement:
    """``clock`` is the business's time zone (``business.clock``): Venmo's own times are in UTC."""
    refuse_personal(text)
    sheet_rows = read_rows(text, MARKER_COLUMN, REQUIRED, "Venmo statement")
    without_id = [sheet for sheet in sheet_rows if not _transaction_id(sheet)]
    for sheet in without_id:
        if sheet.cents("Amount (total)"):
            raise sheet.refuse("there is an amount without a transaction ID")
    statement = WalletStatement()
    coming_in = []
    for row in sorted((_read(sheet) for sheet in sheet_rows if _transaction_id(sheet)), key=lambda row: row.at):
        if row.status in (COMPLETE, ISSUED):
            coming_in.append(row)
        else:
            statement.left_out[row.sheet.text("Status") or "without a status"] += 1
    statement.rows = [_line(row, clock) for row in coming_in]
    require_own_ids(statement.rows)
    _fill_balances(coming_in, statement.rows, _balance(without_id, "Beginning"), _balance(without_id[::-1], "Ending"))
    return statement


def _transaction_id(sheet: SheetRow) -> str:
    return sheet.text("Transaction ID").strip('"').strip()


def _read(sheet: SheetRow) -> _Row:
    clock = f"{sheet.text('Date')} {sheet.text('Time (UTC)')}"
    try:
        at = datetime.strptime(clock, VENMO_TIME).replace(tzinfo=UTC)
    except ValueError as error:
        raise sheet.refuse(f"'{clock}' is not a date and time like 01/31/2027 18:00:00") from error
    total, net, fee = (sheet.cents(f"Amount ({part})") for part in ("total", "net", "fee"))
    if abs(net) > abs(total) or net * total < 0:
        raise sheet.refuse(f"the net, {dollars(net)}, doesn't fit in the total, {dollars(total)}")
    if total > 0 and total - net != abs(fee):  # the fee's own sign differs between files
        raise sheet.refuse(
            f"the total {dollars(total)} less the net {dollars(net)} is not the fee, {dollars(abs(fee))}"
        )
    return _Row(
        sheet=sheet,
        at=at,
        kind=" ".join(sheet.text("Type").lower().split()),
        status=sheet.text("Status").lower(),
        total=total,
        fee=net - total if total > 0 else 0,
        has_odd_figures=total < 0 and (fee != 0 or net not in (0, total)),
    )


def _line(row: _Row, clock: int) -> WalletRow:
    sheet = row.sheet
    role, flag = _what_it_is(row)
    other = sheet.text("Destination") if role == LineRole.TRANSFER else sheet.text("From" if row.total > 0 else "To")
    return WalletRow(
        row_number=sheet.number,
        transaction_id=_transaction_id(sheet),
        date=_our_day(row.at, clock),
        description=words(sheet.text("Type"), other, sheet.text("Note")),
        gross_cents=row.total,
        fee_cents=row.fee,
        role=role,
        flag=flag,
    )


def _our_day(at: datetime, clock: int) -> date:
    """An evening sale has the next day's date in UTC."""
    return us_time.local(clock, at).date()


def _what_it_is(row: _Row) -> tuple[LineRole, str]:
    """The role of a row's line, and why a person must check it. Nothing is guessed: what isn't known is flagged."""
    kind, status = row.sheet.text("Type"), row.sheet.text("Status")
    is_transfer = row.kind == TRANSFER_TO_BANK
    if not is_transfer and row.kind not in PAYMENTS:
        return LineRole.PAYMENT, f"CARDLOT doesn't know the Venmo type '{kind}'."
    if row.status != (ISSUED if is_transfer else COMPLETE):
        return LineRole.PAYMENT, f"Venmo's status for this {kind} is '{status}', which is not usual."
    if row.has_odd_figures:
        return LineRole.PAYMENT, "Venmo lists a fee or a net amount on money that went out. Only the total came in."
    if is_transfer:
        if row.total > 0:
            return LineRole.PAYMENT, "A transfer to the bank that came back, or one from the bank. Check which."
        return LineRole.TRANSFER, ""
    if row.total < 0 and not _paid_from_balance(row):
        source = row.sheet.text("Funding Source")
        if not source:
            return LineRole.PAYMENT, "The file doesn't say if this was paid from the Venmo balance, a bank or a card."
        return (
            LineRole.PAYMENT,
            f"Paid from {source}, not from the Venmo balance. The bank or card has this payment too: count it once.",
        )
    return LineRole.PAYMENT, ""


def _paid_from_balance(row: _Row) -> bool:
    return row.sheet.text("Funding Source").lower() == VENMO_BALANCE


def _balance(rows: Sequence[SheetRow], which: str) -> int | None:
    column = f"{which} Balance"
    return next((sheet.cents(column) for sheet in rows if sheet.text(column)), None)


def _fill_balances(rows: Sequence[_Row], lines: Sequence[WalletRow], beginning: int | None, ending: int | None) -> None:
    """The balance after each line, from the one the month began with. It must end at the balance Venmo gives."""
    from_elsewhere = [bool(row.sheet.text("Funding Source")) and not _paid_from_balance(row) for row in rows]
    moves = [
        0 if row.total < 0 and elsewhere else row.total + row.fee
        for row, elsewhere in zip(rows, from_elsewhere, strict=True)
    ]
    if beginning is None and ending is None:
        return
    if beginning is None:
        beginning = ending - sum(moves)
    if ending is not None and beginning + sum(moves) != ending:
        unsure = [line for line, elsewhere in zip(lines, from_elsewhere, strict=True) if line.flag and not elsewhere]
        if unsure:  # such a row can have moved another amount than it says; the lines come in without a balance
            for line in unsure:
                line.flag += " The statement's balances don't add up with it."
            return
        raise ImportRefused(
            f"The rows lead from {dollars(beginning)} to {dollars(beginning + sum(moves))}, but the statement ends at "
            f"{dollars(ending)}. A row may be missing: export the whole month again. Nothing was imported."
        )
    balance = beginning
    for line, move in zip(lines, moves, strict=True):
        balance += move
        line.balance_cents = balance
