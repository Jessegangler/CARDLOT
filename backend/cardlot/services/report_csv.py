"""Reports as CSV tables: the same rows the screens show, for downloads and the year-end package."""

from __future__ import annotations

import csv
import io

from ..money import fmt
from .reports import Report, TransactionRow

Table = list[list[str]]


def report_table(report: Report) -> Table:
    table = [[report.title], ["Code", "Account", "Amount"]]
    for section in report.sections:
        table.append([section.title])
        table += [[row.code or "", row.name, fmt(row.amount_cents)] for row in section.rows]
        table.append(["", f"Total {section.title}", fmt(section.total_cents)])
    table += [
        ["", name.removesuffix("_cents").replace("_", " ").capitalize(), fmt(value)]
        for name, value in report.totals.items()
    ]
    return table


def transactions_table(rows: list[TransactionRow]) -> Table:
    table = [["Date", "Reference", "Description", "Debit", "Credit", "Running balance"]]
    table += [
        [
            row.entry_date.isoformat(),
            row.reference,
            row.description,
            fmt(row.debit_cents, blank_zero=True),
            fmt(row.credit_cents, blank_zero=True),
            fmt(row.running_balance_cents),
        ]
        for row in rows
    ]
    return table


def csv_text(table: Table) -> str:
    buffer = io.StringIO()
    csv.writer(buffer).writerows(table)
    return buffer.getvalue()
