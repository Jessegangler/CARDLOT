"""The year-end package for the accountant (flowchart B8 C): one zip with every report and the files behind it.

Contents:
* READ-ME-FIRST.txt: a one-page cover sheet with the key totals and what each file is for;
* profit-and-loss.csv, balance-sheet.csv (Dec 31, with partner capital), trial-balance.csv;
* general-ledger.csv: every booked line of the year, so any number can be traced;
* cost-of-goods-by-card.csv: each card sold in the year with its price, cost and profit;
* refunds-and-returns.csv: what was given back or came back in the year, with its date, also for older sales;
* unsold-inventory.csv: cards in stock on Dec 31, at cost;
* sales-tax-by-quarter.csv: the Michigan return figures for Q1 to Q4;
* partner-shares.csv: the year's net profit and each partner's third, for the 1065 and the K-1s;
* platform-sales.csv: eBay and Whatnot income in the books, to check against their 1099-Ks;
* receipts/: every receipt kept with an entry dated in the year;
* uploads/: the original files behind the year: eBay payouts and statements by the dates inside them (December's
  files usually arrive in January), other files by the day they were uploaded.
"""

from __future__ import annotations

import io
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    Account,
    Card,
    FeedLine,
    JournalEntry,
    JournalLine,
    Payout,
    Receipt,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
)
from ..money import fmt, split_even
from . import dashboard, low_value_cards, periods, problems, reports, statements
from .receipts import RECEIPTS_FOLDER
from .report_files import Table, csv_text, grid_table, statement_grid
from .sale_changes import SaleChange, SalesOnDay, sale_changes
from .uploads import UPLOADS_FOLDER

QUARTERS = ("Q1", "Q2", "Q3", "Q4")
COVER_SHEET = "READ-ME-FIRST.txt"
# What each file in the package is for, in the order the cover sheet lists them.
FILE_GUIDE = {
    "profit-and-loss.csv": "Income and expenses for the year.",
    "balance-sheet.csv": "Assets, liabilities and each partner's capital on Dec 31.",
    "trial-balance.csv": "Every account's balance on Dec 31.",
    "general-ledger.csv": "Every booked line of the year, to trace any number.",
    "cost-of-goods-by-card.csv": "Each card sold: price, cost and profit.",
    "refunds-and-returns.csv": "Refunds, returns and cancelled sales by date, older sales included.",
    "unsold-inventory.csv": "Cards in stock on Dec 31, at cost.",
    "sales-tax-by-quarter.csv": "Michigan sales tax figures, Q1 to Q4.",
    "partner-shares.csv": "Net profit and each partner's third (1065 and K-1s).",
    "platform-sales.csv": "eBay and Whatnot income, to check against their 1099-Ks.",
    "receipts/": "Receipts kept with the year's entries, named <entry>-<receipt>-<name>.",
    "uploads/": "The original statements, payout files and imports behind the year.",
}
# The platforms that send a 1099-K.
PLATFORMS = {"ebay": "eBay", "whatnot": "Whatnot"}


@dataclass(frozen=True)
class TaxSummary:
    """What the accountant needs at tax time beyond the reports: the partners' shares and the 1099-K check."""

    year: int
    net_profit_cents: int
    partner_shares: dict[str, int]
    platform_sales: dict[str, int]
    giveaways: low_value_cards.Pool  # low-value cards, and logged ones


def tax_summary(session: Session, year: int) -> TaxSummary:
    """Each partner's share is the one the profit split books (periods.split_year_profit), cent for cent."""
    first, last = date(year, 1, 1), date(year, 12, 31)
    profit = reports.net_profit_cents(session, first, last)
    shares = split_even(profit, len(periods.PARTNERS_IN_SPLIT))
    from_pile = low_value_cards.given_away(session, first, last)
    logged = problems.cards_given_away(session, first, last)
    sales = dashboard.sales_by_channel(session, first, last)
    return TaxSummary(
        year=year,
        net_profit_cents=profit,
        partner_shares={partner.value: share for partner, share in zip(periods.PARTNERS_IN_SPLIT, shares, strict=True)},
        platform_sales={channel: sales[channel] for channel in PLATFORMS},
        giveaways=low_value_cards.Pool(from_pile.cards + logged.cards, from_pile.cost_cents + logged.cost_cents),
    )


def package_name(year: int) -> str:
    return f"cardlot-year-end-{year}.zip"


def year_end_package(session: Session, year: int, files_dir: Path | None) -> bytes:
    first, last = date(year, 1, 1), date(year, 12, 31)
    summary = tax_summary(session, year)
    changes = sale_changes(session)
    tables = {
        "profit-and-loss.csv": grid_table(statement_grid(statements.profit_and_loss(session, first, last))),
        "balance-sheet.csv": grid_table(statement_grid(statements.balance_sheet(session, last))),
        "trial-balance.csv": grid_table(statement_grid(statements.trial_balance(session, last))),
        "general-ledger.csv": _general_ledger(session, first, last),
        "cost-of-goods-by-card.csv": _cost_of_goods_by_card(session, first, last, SalesOnDay(changes, last)),
        "refunds-and-returns.csv": _refunds_and_returns([c for c in changes if first <= c.day <= last]),
        "unsold-inventory.csv": _unsold_inventory(session, last),
        "sales-tax-by-quarter.csv": _sales_tax_by_quarter(session, year),
        **_tax_summary_tables(summary),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as package:
        package.writestr(COVER_SHEET, _cover_sheet(summary))
        for name, table in tables.items():
            package.writestr(name, csv_text(table))
        for upload in _uploads_of_year(session, files_dir, year):
            package.write(upload, f"{UPLOADS_FOLDER}/{upload.name}")
        for stored_path, name in _receipts_of_year(session, files_dir, first, last):
            package.write(stored_path, f"{RECEIPTS_FOLDER}/{name}")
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


def _cost_of_goods_by_card(session: Session, first: date, last: date, on_last_day: SalesOnDay) -> Table:
    """Sales booked in the app, as they stood on ``last``: a later refund is in the next year's refunds-and-returns.
    Cards sold before go-live are in the Xero history, not here."""
    rows = session.execute(
        select(Sale, SaleItem, Card)
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .join(Card, Card.id == SaleItem.card_id)
        .where(Sale.sale_date.between(first, last))
        .order_by(Sale.sale_date, Sale.id, SaleItem.id)
    ).all()
    from_pile = session.execute(
        select(Sale, SalePileItem)
        .join(SalePileItem, SalePileItem.sale_id == Sale.id)
        .where(Sale.sale_date.between(first, last))
        .order_by(Sale.sale_date, Sale.id, SalePileItem.id)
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
            on_last_day.outcome(item).value,
            fmt(item.price_cents),
            fmt(on_last_day.refunded_cents(item), blank_zero=True),
            fmt(item.cost_cents),
            fmt(item.net_after_fees_cents),
        ]
        for sale, item, card in rows
    ]
    table += [
        [
            sale.sale_date.isoformat(),
            sale.channel.value,
            sale.order_number,
            "",
            f"{item.count:,} x {item.description}, kept by count",
            f"{returned:,} came back" if (returned := on_last_day.cards_returned(item)) else SaleItemOutcome.SOLD.value,
            fmt(item.price_cents),
            fmt(on_last_day.refunded_cents(item), blank_zero=True),
            fmt(item.cost_cents),
            "",
        ]
        for sale, item in from_pile
    ]
    return table


def _refunds_and_returns(changes: Sequence[SaleChange]) -> Table:
    table = [
        [
            "Date",
            "What",
            "Sale date",
            "Channel",
            "Order",
            "Serial",
            "Card",
            "Refunded",
            "Shipping refunded",
            "Cost back",
        ]
    ]
    for change in changes:
        serial, name = _sold_thing(change.item)
        table.append(
            [
                change.day.isoformat(),
                change.what,
                change.sale.sale_date.isoformat(),
                change.sale.channel.value,
                change.sale.order_number,
                serial,
                name,
                fmt(change.refunded_cents, blank_zero=True),
                fmt(change.shipping_cents, blank_zero=True),
                fmt(change.cost_back_cents, blank_zero=True),
            ]
        )
    return table


def _sold_thing(item: SaleItem | SalePileItem | None) -> tuple[str, str]:
    if item is None:
        return "", "Shipping"
    if isinstance(item, SaleItem):
        return item.card.serial, item.card.description
    return "", f"{item.count:,} x {item.description}, kept by count"


def _unsold_inventory(session: Session, last: date) -> Table:
    """Cards bought by ``last`` that are unsold today or were sold after it. A card written off after ``last``
    is left out, because cards keep no status history."""
    sold_later = (
        select(SaleItem.card_id).join(Sale).where(Sale.sale_date > last, SaleItem.outcome == SaleItemOutcome.SOLD)
    )
    bought_by_then = Card.purchase_date.is_(None) | (Card.purchase_date <= last)
    in_stock = Card.status.in_(periods.UNSOLD_STATUSES) | Card.id.in_(sold_later)
    cards = session.scalars(select(Card).where(bought_by_then, in_stock).order_by(Card.serial)).all()
    cards = [card for card in cards if not card.is_someone_elses]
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
    low_value = low_value_cards.pool(session, last)
    if low_value.cards:
        name = f"{low_value_cards.POOL_DESCRIPTION}, {low_value.cards:,} kept by count"
        table.append(["", name, "", "", fmt(low_value.cost_cents)])
    total = sum(card.cost_cents for card in cards) + low_value.cost_cents
    table.append(["", "Total", "", "", fmt(total)])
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


def _tax_summary_tables(summary: TaxSummary) -> dict[str, Table]:
    shares = [["Partner", "Share", "Net profit share"]]
    shares += [[partner.title(), "1/3", fmt(cents)] for partner, cents in summary.partner_shares.items()]
    shares.append(["Total", "", fmt(summary.net_profit_cents)])
    platforms = [["Platform", f"Income in the books, {summary.year}"]]
    platforms += [[PLATFORMS[channel], fmt(cents)] for channel, cents in summary.platform_sales.items()]
    platforms.append(["A 1099-K shows gross sales before fees and refunds, so it is usually higher.", ""])
    return {"partner-shares.csv": shares, "platform-sales.csv": platforms}


def _receipts_of_year(session: Session, files_dir: Path | None, first: date, last: date) -> list[tuple[Path, str]]:
    """Each receipt as <entry id>-<receipt id>-<its original name>, so names never clash and each finds its entry."""
    if files_dir is None:
        return []
    rows = session.execute(
        select(Receipt.id, Receipt.entry_id, Receipt.file_name, Receipt.stored_name)
        .join(JournalEntry, JournalEntry.id == Receipt.entry_id)
        .where(JournalEntry.entry_date.between(first, last))
        .order_by(Receipt.id)
    )
    found = []
    for receipt_id, entry_id, file_name, stored_name in rows:
        path = files_dir / RECEIPTS_FOLDER / stored_name
        if path.is_file():
            found.append((path, f"{entry_id}-{receipt_id}-{Path(file_name).name}"))
    return found


def _cover_sheet(summary: TaxSummary) -> str:
    """Key totals first, then one line per file, so the accountant knows where to look before opening anything."""
    lines = [
        f"CARDLOT tax-time package, {summary.year}",
        "A three-partner LLC taxed as a partnership; each partner holds one third.",
        "",
        "Key totals",
        f"  Net profit: {fmt(summary.net_profit_cents)}",
    ]
    lines += [f"  {partner.title()}'s third: {fmt(cents)}" for partner, cents in summary.partner_shares.items()]
    lines += [
        f"  {PLATFORMS[channel]} income (1099-K check): {fmt(cents)}"
        for channel, cents in summary.platform_sales.items()
    ]
    lines += _giveaway_lines(summary.giveaways)
    lines += ["", "Files (CSV files open in Excel)"]
    lines += [f"  {name:<28} {purpose}" for name, purpose in FILE_GUIDE.items()]
    return "\r\n".join(lines) + "\r\n"


def _giveaway_lines(giveaways: low_value_cards.Pool) -> list[str]:
    """Giving stock away can owe Michigan use tax on its purchase price (Mich. Admin. Code R 205.112). The app cannot
    know whether tax was paid when the cards were bought, so it asks the accountant instead of booking anything."""
    if not giveaways.cards:
        return []
    return [
        "",
        "For the accountant to confirm",
        f"  {giveaways.cards:,} cards were given away as marketing. Their cost, {fmt(giveaways.cost_cents)},",
        "  is in 6000 Advertising and not in 5000 Cost of Goods Sold.",
        "  Is Michigan use tax (6% of that cost) due on them? None is booked.",
    ]
