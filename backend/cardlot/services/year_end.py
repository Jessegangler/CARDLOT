"""The year-end package for the accountant (flowchart B8 C): one zip with every report and the files behind it.

Contents:
* profit-and-loss.csv, balance-sheet.csv (Dec 31, with partner capital), trial-balance.csv;
* general-ledger.csv: every booked line of the year, so any number can be traced;
* cost-of-goods-by-card.csv: each card sold in the year with its price, cost and profit;
* unsold-inventory.csv: cards in stock on Dec 31, at cost;
* sales-tax-by-quarter.csv: the Michigan return figures for Q1 to Q4;
* uploads/: the original files behind the year: eBay payouts and statements by the dates inside them (December's
  files usually arrive in January), other files by the day they were uploaded.
"""

from __future__ import annotations

import io
import zipfile
from datetime import date
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Account, Card, FeedLine, JournalEntry, JournalLine, Payout, Sale, SaleItem, SaleItemOutcome
from ..money import fmt
from . import periods, reports
from .report_csv import Table, csv_text, report_table
from .uploads import UPLOADS_FOLDER

QUARTERS = ("Q1", "Q2", "Q3", "Q4")


def package_name(year: int) -> str:
    return f"cardlot-year-end-{year}.zip"


def year_end_package(session: Session, year: int, files_dir: Path | None) -> bytes:
    first, last = date(year, 1, 1), date(year, 12, 31)
    tables = {
        "profit-and-loss.csv": report_table(reports.profit_and_loss(session, first, last)),
        "balance-sheet.csv": report_table(reports.balance_sheet(session, last)),
        "trial-balance.csv": report_table(reports.trial_balance(session, last)),
        "general-ledger.csv": _general_ledger(session, first, last),
        "cost-of-goods-by-card.csv": _cost_of_goods_by_card(session, first, last),
        "unsold-inventory.csv": _unsold_inventory(session, last),
        "sales-tax-by-quarter.csv": _sales_tax_by_quarter(session, year),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as package:
        for name, table in tables.items():
            package.writestr(name, csv_text(table))
        for upload in _uploads_of_year(session, files_dir, year):
            package.write(upload, f"{UPLOADS_FOLDER}/{upload.name}")
    return buffer.getvalue()


def _general_ledger(session: Session, first: date, last: date) -> Table:
    rows = session.execute(
        select(JournalEntry, JournalLine, Account)
        .join(JournalLine, JournalLine.entry_id == JournalEntry.id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(JournalEntry.status.in_(reports.BOOKED_STATUSES), JournalEntry.entry_date.between(first, last))
        .order_by(JournalEntry.entry_date, JournalEntry.id, JournalLine.id)
    ).all()
    table = [["Date", "Entry", "Reference", "Source", "Status", "Code", "Account", "Description", "Debit", "Credit"]]
    table += [
        [
            entry.entry_date.isoformat(),
            str(entry.id),
            entry.reference,
            entry.source.value,
            entry.status.value,
            account.code or "",
            account.name,
            line.description,
            fmt(line.debit_cents, blank_zero=True),
            fmt(line.credit_cents, blank_zero=True),
        ]
        for entry, line, account in rows
    ]
    return table


def _cost_of_goods_by_card(session: Session, first: date, last: date) -> Table:
    """Sales booked in the app. Cards sold before go-live are in the Xero history, not here."""
    rows = session.execute(
        select(Sale, SaleItem, Card)
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .join(Card, Card.id == SaleItem.card_id)
        .where(Sale.sale_date.between(first, last))
        .order_by(Sale.sale_date, Sale.id, SaleItem.id)
    ).all()
    table = [
        ["Sale date", "Channel", "Order", "Serial", "Card", "Outcome", "Price", "Refunded", "Cost", "Net after fees"]
    ]
    table += [
        [
            sale.sale_date.isoformat(),
            sale.channel.value,
            sale.order_number,
            card.serial,
            card.description,
            item.outcome.value,
            fmt(item.price_cents),
            fmt(item.refunded_cents, blank_zero=True),
            fmt(item.cost_cents),
            fmt(item.net_after_fees_cents),
        ]
        for sale, item, card in rows
    ]
    return table


def _unsold_inventory(session: Session, last: date) -> Table:
    """Cards bought by ``last`` that are unsold today or were sold after it. A card written off after ``last``
    is left out, because cards keep no status history."""
    sold_later = (
        select(SaleItem.card_id).join(Sale).where(Sale.sale_date > last, SaleItem.outcome == SaleItemOutcome.SOLD)
    )
    bought_by_then = Card.purchase_date.is_(None) | (Card.purchase_date <= last)
    in_stock = Card.status.in_(periods.UNSOLD_STATUSES) | Card.id.in_(sold_later)
    cards = session.scalars(select(Card).where(bought_by_then, in_stock).order_by(Card.serial)).all()
    table = [[f"Unsold inventory on {last.isoformat()}"], ["Serial", "Card", "Status", "Purchase date", "Cost"]]
    table += [
        [
            card.serial,
            card.description,
            card.status.value,
            card.purchase_date.isoformat() if card.purchase_date else "",
            fmt(card.cost_cents),
        ]
        for card in cards
    ]
    table.append(["", "Total", "", "", fmt(sum(card.cost_cents for card in cards))])
    return table


def _sales_tax_by_quarter(session: Session, year: int) -> Table:
    table = [["Quarter", "Michigan taxable", "Out of state", "Shipping left out", "Tax collected", "Tax owed at end"]]
    for quarter in QUARTERS:
        figures = periods.sales_tax_quarter(session, f"{year}-{quarter}")
        table.append(
            [
                figures.quarter,
                fmt(figures.michigan_taxable_cents),
                fmt(figures.out_of_state_cents),
                fmt(figures.shipping_left_out_cents),
                fmt(figures.tax_collected_cents),
                fmt(figures.tax_owed_cents),
            ]
        )
    return table


def _uploads_of_year(session: Session, files_dir: Path | None, year: int) -> list[Path]:
    """eBay payout files and statements belong to the year of the payouts and lines in them. Any other upload
    (Xero history, inventory sheet) to the year it was uploaded: kept names start with <YYYYMMDD-HHMMSS>."""
    if files_dir is None or not (files_dir / UPLOADS_FOLDER).is_dir():
        return []
    first, last = date(year, 1, 1), date(year, 12, 31)
    dated = session.execute(select(Payout.file_name, Payout.deposit_date)).all()
    dated += session.execute(select(FeedLine.file_name, FeedLine.line_date)).all()
    dated_files = {name for name, _ in dated}
    in_year = {name for name, day in dated if first <= day <= last}
    return sorted(
        path
        for path in (files_dir / UPLOADS_FOLDER).iterdir()
        if path.name in in_year or (path.name not in dated_files and path.name.startswith(str(year)))
    )
