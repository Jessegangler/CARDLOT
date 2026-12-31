"""Xero 'Journal Report' export (Reports > Journal Report > Export to Excel), flowchart B10 D.

Layout of the real file: a title block, a header row starting with 'Date', then one block per journal:
    'ID 231 eBay'                                  <- journal title row
    date, 231, '4000', 'Sale of Goods', 0, 50.0... <- one row per line (code blank for bank accounts)
    'Total', ...                                   <- end of the journal
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime

from ..errors import ImportRefused
from .common import read_amount

HEADER = ["Date", "Journal ID", "Account Code", "Account", "Debit", "Credit"]
TITLE_PATTERN = re.compile(r"^ID (\d+)\s*(.*)$")
TOTAL_LABEL = "Total"


@dataclass
class XeroLine:
    account_code: str | None
    account_name: str
    debit_cents: int
    credit_cents: int


@dataclass
class XeroJournal:
    journal_id: int
    title: str
    journal_date: date | None = None
    lines: list[XeroLine] = field(default_factory=list)


def looks_like(rows: list[list[object]]) -> bool:
    return bool(rows) and str(rows[0][0] or "").strip() == "Journal Report"


def parse(rows: list[list[object]]) -> list[XeroJournal]:
    header_index = next(
        (i for i, row in enumerate(rows[:20]) if [str(c or "").strip() for c in row[: len(HEADER)]] == HEADER), -1
    )
    if header_index < 0:
        raise ImportRefused(
            "This is not a Xero Journal Report: the columns 'Date', 'Journal ID' and 'Account Code' are missing. "
            "Nothing was imported."
        )
    journals: list[XeroJournal] = []
    current: XeroJournal | None = None
    for number, row in enumerate(rows[header_index + 1 :], start=header_index + 2):
        first = row[0] if row else None
        if first is None or str(first).strip() == "":
            continue
        if isinstance(first, str):
            text = first.strip()
            title = TITLE_PATTERN.match(text)
            if title:
                current = XeroJournal(journal_id=int(title.group(1)), title=title.group(2).strip())
                journals.append(current)
            elif text != TOTAL_LABEL:
                raise ImportRefused(f"Row {number}: unexpected text '{text}'. Nothing was imported.")
            continue
        if current is None:
            raise ImportRefused(f"Row {number}: a journal line before any 'ID ...' title. Nothing was imported.")
        current.journal_date = _as_date(first)
        current.lines.append(
            XeroLine(
                account_code=str(row[2]).strip() if row[2] not in (None, "") else None,
                account_name=str(row[3] or "").strip(),
                debit_cents=read_amount(row[4], number),
                credit_cents=read_amount(row[5], number),
            )
        )
    if not journals:
        raise ImportRefused("The Journal Report has no journals. Nothing was imported.")
    return journals


def _as_date(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    raise ImportRefused(f"'{value}' is not a date. Nothing was imported.")
