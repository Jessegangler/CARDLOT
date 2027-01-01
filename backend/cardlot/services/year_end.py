"""The year-end package for the accountant (flowchart B8 C): one zip with every report and the files behind it.

Contents:
* READ-ME-FIRST.txt: a one-page cover sheet with the key totals and what each file is for;
The year is the business year; "Dec 31" below means its last day.

* profit-and-loss.csv, balance-sheet.csv (Dec 31, with each owner's capital), trial-balance.csv;
* general-ledger.csv: every booked line of the year, so any number can be traced;
* cost-of-goods-by-card.csv: each card sold or traded away in the year with its price, cost and profit;
* refunds-and-returns.csv: what was given back or came back in the year, with its date, also for older sales;
* unsold-inventory.csv: cards in stock on Dec 31, at cost;
* sales-tax.csv: the figures of each state and filing period, where the business collects sales tax;
* schedule-c.csv or owner-pay.csv, for a business that files that way: see tax_files.py;
* partner-shares.csv: the year's net profit and each partner's share, for the 1065 and the K-1s. Only for a business
  that splits its profit;
* platform-sales.csv: eBay and Whatnot income in the books, to check against their 1099-Ks;
* mileage-log.csv: every drive of the calendar year the business year starts in, with totals per driver;
* receipts/: every receipt kept with an entry dated in the year;
* uploads/: the original files behind the year: eBay payouts and statements by the dates inside them (December's
  files usually arrive in January), other files by the day they were uploaded.
"""

from __future__ import annotations

import io
import zipfile
from collections.abc import Sequence
from dataclasses import astuple, dataclass, replace
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    Account,
    Card,
    Channel,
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
from ..money import fmt
from . import (
    business,
    dashboard,
    features,
    low_value_cards,
    mileage_file,
    owners,
    periods,
    problems,
    reports,
    sales_tax,
    sales_tax_returns,
    selling_places,
    statements,
    stock_on_date,
    tax_files,
    tax_filing,
    trades,
    workers,
)
from .kept_files import kept_file
from .receipts import RECEIPTS_FOLDER
from .report_files import Table, csv_text, grid_table, statement_grid
from .sale_changes import SaleChange, SalesOnDay, sale_changes
from .uploads import UPLOADS_FOLDER

SALES_TAX_FILE = "sales-tax.csv"
COVER_SHEET = "READ-ME-FIRST.txt"
PARTNER_SHARES = "partner-shares.csv"
CONTRACTORS = "contractors.csv"
PAYROLL = "payroll.csv"
# What each file in the package is for, in the order the cover sheet lists them.
FILE_GUIDE = {
    tax_files.SCHEDULE_C: "The Profit and Loss by the lines of Schedule C.",
    tax_files.OWNER_PAY: "What each owner took out and put in.",
    "profit-and-loss.csv": "Income and expenses for the year.",
    "balance-sheet.csv": "Assets, liabilities and each owner's capital on {last}.",
    "trial-balance.csv": "Every account's balance on {last}.",
    "general-ledger.csv": "Every booked line of the year, to trace any number.",
    "cost-of-goods-by-card.csv": "Each card sold or traded away: price, cost and profit.",
    "refunds-and-returns.csv": "Refunds, returns, cancelled sales and undone trades by date, older ones included.",
    "unsold-inventory.csv": "Cards in stock on {last}, at cost.",
    CONTRACTORS: "What each contractor was paid from Jan 1 to Dec 31, and who may need a 1099-NEC.",
    PAYROLL: "Each pay run of the year as the payroll company worked it out, next to the wages in the books.",
    SALES_TAX_FILE: "Sales tax figures for each state and filing period.",
    PARTNER_SHARES: "Net profit and each partner's share (1065 and K-1s).",
    "platform-sales.csv": "{platforms} income, to check against their 1099-Ks.",
    "mileage-log.csv": "Drives from Jan 1 to Dec 31, {year}, with totals per driver.",
    "receipts/": "Receipts kept with the year's entries, named <entry>-<receipt>-<name>.",
    "uploads/": "The original statements, payout files and imports behind the year.",
}
COUNT_WORDS = {2: "two", 3: "three", 4: "four", 5: "five", 6: "six"}
EQUAL_SHARES = {2: "one half", 3: "one third", 4: "one quarter"}
SHARE_NOUNS = {"1/3": "third"}
# The platforms that send a 1099-K.
PLATFORMS = {"ebay": "eBay", "whatnot": "Whatnot"}


@dataclass(frozen=True)
class TaxSummary:
    """What the accountant needs at tax time beyond the reports: the partners' shares and the 1099-K check."""

    year: int
    net_profit_cents: int
    partner_shares: dict[str, int]  # by name; empty when nothing is split
    share_words: dict[str, str]  # what each has: "40%", "1/3", or "40%, then 50%"
    no_split_because: str
    filing: tax_filing.Filing  # the forms and questions that fit how the business files
    platform_sales: dict[str, int]
    place_sales: dict[str, int]  # at the business's own places that sold something, by name (#493)
    giveaways: low_value_cards.Pool  # low-value cards, and logged ones


def tax_summary(session: Session, year: int) -> TaxSummary:
    """Each partner's share is the one the profit split books (periods.split_year_profit), cent for cent. When that
    can't be split, there are no shares either, and it says why."""
    first, last = business.year_bounds(session, year)
    profit = reports.net_profit_cents(session, first, last)
    why = periods.why_no_split(session, year)
    shares = [] if why else periods.owners_shares(session, year)
    from_pile = low_value_cards.given_away(session, first, last)
    logged = problems.cards_given_away(session, first, last)
    sales = dashboard.sales_by_channel(session, first, last)
    return TaxSummary(
        year=year,
        net_profit_cents=profit,
        partner_shares={owner.name: share for owner, share in shares},
        share_words={owner.name: owners.words_between(session, owner, first, last) for owner, _ in shares},
        no_split_because=why,
        filing=tax_filing.filing(session, year),
        platform_sales={channel: sales[channel] for channel in PLATFORMS},
        place_sales={name: sales[place] for place, name in selling_places.names(session).items() if place in sales},
        giveaways=low_value_cards.Pool(from_pile.cards + logged.cards, from_pile.cost_cents + logged.cost_cents),
    )


def package_name(year: int) -> str:
    return f"cardlot-year-end-{year}.zip"


def year_end_package(session: Session, year: int, files_dir: Path | None) -> bytes:
    first, last = business.year_bounds(session, year)
    summary = tax_summary(session, year)
    off = features.turned_off(session)
    in_use = {channel: cents for channel, cents in summary.platform_sales.items() if cents or channel not in off}
    summary = replace(summary, platform_sales=in_use)
    changes = sale_changes(session)
    name = business.report_name(session)

    def printed(statement: statements.Statement) -> Table:
        return grid_table(replace(statement_grid(statement), organisation=name))

    tables = {
        "profit-and-loss.csv": printed(statements.profit_and_loss(session, first, last)),
        "balance-sheet.csv": printed(statements.balance_sheet(session, last)),
        "trial-balance.csv": printed(statements.trial_balance(session, last)),
        "general-ledger.csv": _general_ledger(session, first, last),
        "cost-of-goods-by-card.csv": _cost_of_goods_by_card(session, first, last, SalesOnDay(changes, last)),
        "refunds-and-returns.csv": _refunds_and_returns(
            [c for c in changes if first <= c.day <= last],
            selling_places.names(session),
            _trades_undone(session, first, last),
        ),
        "unsold-inventory.csv": _unsold_inventory(session, last),
        **_sales_tax(session, first, last, changes),
        **_tax_summary_tables(summary),
        **{
            name: build(session, first, last)
            for name, build in tax_files.FILES_BY_TREATMENT.get(summary.filing.treatment, {}).items()
        },
        "mileage-log.csv": mileage_file.log_table(session, year),
    }
    contractors = workers.contractor_list(session, _calendar_year_in(first, last))
    if contractors is not None:
        tables[CONTRACTORS] = contractors
    payroll = tax_files.payroll(session, first, last)
    if payroll is not None:
        tables[PAYROLL] = payroll
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as package:
        cover = _cover_sheet(
            summary,
            business.profile(session).legal_structure,
            first,
            last,
            sales_tax.home_rule(session, last),
            files=[*tables, f"{RECEIPTS_FOLDER}/", f"{UPLOADS_FOLDER}/"],
        )
        package.writestr(COVER_SHEET, cover)
        for name, table in tables.items():
            package.writestr(name, csv_text(table))
        for upload in _uploads_of_year(session, files_dir, first, last):
            package.write(upload, f"{UPLOADS_FOLDER}/{upload.name}")
        for stored_path, name in _receipts_of_year(session, files_dir, first, last):
            package.write(stored_path, f"{RECEIPTS_FOLDER}/{name}")
    return buffer.getvalue()


def _calendar_year_in(first: date, last: date) -> int:
    """The one whose December 31 is in this business year, because its 1099s are due next."""
    return first.year if date(first.year, 12, 31) <= last else last.year


def _general_ledger(session: Session, first: date, last: date) -> Table:
    rows = session.execute(
        select(
            JournalEntry.entry_date,
            JournalEntry.id,
            JournalEntry.reference,
            JournalEntry.source,
            JournalEntry.status,
            Account.code,
            Account.name,
            JournalLine.description,
            JournalLine.debit_cents,
            JournalLine.credit_cents,
        )
        .join(JournalLine, JournalLine.entry_id == JournalEntry.id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(JournalEntry.status.in_(reports.BOOKED_STATUSES), JournalEntry.entry_date.between(first, last))
        .order_by(JournalEntry.entry_date, JournalEntry.id, JournalLine.id)
    ).all()
    table = [["Date", "Entry", "Reference", "Source", "Status", "Code", "Account", "Description", "Debit", "Credit"]]
    table += [
        [
            row.entry_date.isoformat(),
            str(row.id),
            row.reference,
            row.source.value,
            row.status.value,
            row.code or "",
            row.name,
            row.description,
            fmt(row.debit_cents, blank_zero=True),
            fmt(row.credit_cents, blank_zero=True),
        ]
        for row in rows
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
    places = selling_places.names(session)
    table = [
        ["Sale date", "Channel", "Order", "Serial", "Card", "Outcome", "Price", "Refunded", "Cost", "Net after fees"]
    ]
    table += [
        [
            sale.sale_date.isoformat(),
            places.get(sale.channel, sale.channel.value),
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
            places.get(sale.channel, sale.channel.value),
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
    table += [
        [
            out.trade_date.isoformat(),
            Channel.TRADE.value,
            "",
            out.card.serial,
            out.card.description,
            "traded away",
            fmt(out.price_cents),
            "",
            fmt(out.cost_cents),
            "",
        ]
        for out in trades.traded_out(session, as_of=last)
        if first <= out.trade_date <= last
    ]
    return table


def _refunds_and_returns(changes: Sequence[SaleChange], places: dict[str, str], trades_undone: Table) -> Table:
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
                places.get(change.sale.channel, change.sale.channel.value),
                change.sale.order_number,
                serial,
                name,
                fmt(change.refunded_cents, blank_zero=True),
                fmt(change.shipping_cents, blank_zero=True),
                fmt(change.cost_back_cents, blank_zero=True),
            ]
        )
    return [table[0], *sorted([*table[1:], *trades_undone], key=lambda row: row[0])]


def _trades_undone(session: Session, first: date, last: date) -> Table:
    """Trades of an earlier year that were undone in this one (#722). One undone in its own year is in no list."""
    table = []
    for out in trades.traded_out(session, as_of=first - timedelta(days=1)):
        undone = session.get(JournalEntry, out.undone_by_id) if out.undone_by_id is not None else None
        if undone is not None and out.trade_date < first and undone.entry_date <= last:
            table.append(
                [
                    undone.entry_date.isoformat(),
                    undone.reference,
                    out.trade_date.isoformat(),
                    Channel.TRADE.value,
                    "",
                    out.card.serial,
                    out.card.description,
                    fmt(out.price_cents, blank_zero=True),
                    "",
                    fmt(out.cost_cents, blank_zero=True),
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
    """What was in stock on ``last``, whatever happened to it since. It adds up to 1290 on the balance sheet."""
    stock = stock_on_date.stock_on(session, last)
    table = [[f"Unsold inventory on {last.isoformat()}"], ["Serial", "Card", "Purchase date", "Cost"]]
    table += [
        [
            card.serial,
            card.description,
            card.purchase_date.isoformat() if card.purchase_date else "",
            fmt(card.cost_cents),
        ]
        for card in stock.cards
    ]
    if stock.pile.cards:
        name = f"{low_value_cards.POOL_DESCRIPTION}, {stock.pile.cards:,} kept by count"
        table.append(["", name, "", fmt(stock.pile.cost_cents)])
    table.append(["", "Total", "", fmt(stock.cost_cents)])
    return table


def _sales_tax(session: Session, first: date, last: date, changes: Sequence[SaleChange]) -> dict[str, Table]:
    """One list per state, by how often it is filed. No file for a business that collects no sales tax."""
    table = [
        [
            "State",
            "Period",
            "Taxable",
            "Not taxed by this state",
            "Shipping left out",
            "Tax collected",
            "Tax owed at end",
        ]
    ]
    for tax in sales_tax.states(session):
        for period in sales_tax_returns.periods_ending_between(tax.files, first, last):
            figures = sales_tax_returns.sales_tax_return(session, tax.state, period, changes)
            state, name, *cents = astuple(figures)
            table.append([state, name, *map(fmt, cents)])
    return {SALES_TAX_FILE: table} if len(table) > 1 else {}


def _uploads_of_year(session: Session, files_dir: Path | None, first: date, last: date) -> list[Path]:
    """eBay payout files and statements belong to the year of the payouts and lines in them. Any other upload
    (Xero history, inventory sheet) to the year it was uploaded: kept names start with <YYYYMMDD-HHMMSS>."""
    if files_dir is None or not (files_dir / UPLOADS_FOLDER).is_dir():
        return []
    uploaded = (f"{first:%Y%m%d}", f"{last:%Y%m%d}")
    dated = session.execute(select(Payout.file_name, Payout.deposit_date)).all()
    dated += session.execute(select(FeedLine.file_name, FeedLine.line_date)).all()
    dated_files = {name for name, _ in dated}
    in_year = {name for name, day in dated if first <= day <= last}
    return sorted(
        path
        for path in (files_dir / UPLOADS_FOLDER).iterdir()
        if path.name in in_year or (path.name not in dated_files and uploaded[0] <= path.name[:8] <= uploaded[1])
    )


def _tax_summary_tables(summary: TaxSummary) -> dict[str, Table]:
    tables = {}
    if summary.partner_shares:
        shares = [["Partner", "Share", "Net profit share"]]
        shares += [[name, summary.share_words[name], fmt(cents)] for name, cents in summary.partner_shares.items()]
        shares.append(["Total", "", fmt(summary.net_profit_cents)])
        tables[PARTNER_SHARES] = shares
    if summary.platform_sales or summary.place_sales:
        platforms = [["Platform", f"Income in the books, {summary.year}"]]
        platforms += [[PLATFORMS[channel], fmt(cents)] for channel, cents in summary.platform_sales.items()]
        platforms += [[name, fmt(cents)] for name, cents in summary.place_sales.items()]
        platforms.append(["A 1099-K shows gross sales before fees and refunds, so it is usually higher.", ""])
        tables["platform-sales.csv"] = platforms
    return tables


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
        path = kept_file(files_dir, RECEIPTS_FOLDER, stored_name)
        if path is not None:
            found.append((path, f"{entry_id}-{receipt_id}-{Path(file_name).name}"))
    return found


def _cover_sheet(
    summary: TaxSummary, structure: str, first: date, last: date, home_tax: sales_tax.TaxRule, *, files: list[str]
) -> str:
    """Key totals first, then one line per file, so the accountant knows where to look before opening anything."""
    lines = [
        f"CARDLOT tax-time package, {summary.year}",
        _split_line(summary, structure),
        *_business_year_lines(first, last),
        "",
        "Key totals",
        f"  Net profit: {fmt(summary.net_profit_cents)}",
    ]
    lines += [
        f"  {name}'s {SHARE_NOUNS.get(summary.share_words[name], summary.share_words[name])}: {fmt(cents)}"
        for name, cents in summary.partner_shares.items()
    ]
    lines += [
        f"  {PLATFORMS[channel]} income (1099-K check): {fmt(cents)}"
        for channel, cents in summary.platform_sales.items()
    ]
    lines += [f"  {name} income (1099-K check): {fmt(cents)}" for name, cents in summary.place_sales.items()]
    lines += _filing_lines(summary)
    lines += _giveaway_lines(summary.giveaways, home_tax)
    lines += ["", "Files (CSV files open in Excel)"]
    last_day = f"{last:%b} {last.day}"
    platforms = " and ".join([*(PLATFORMS[channel] for channel in summary.platform_sales), *summary.place_sales])
    opened_first = tax_files.FIRST_FILES.get(summary.filing.treatment, ())
    lines += [
        f"  {name:<28} {FILE_GUIDE[name].format(last=last_day, year=summary.year, platforms=platforms)}"
        for name in [*opened_first, *(name for name in FILE_GUIDE if name not in opened_first)]
        if name in files
    ]
    lines += ["", "Made by CARDLOT from what was entered in it. Not tax or legal advice: check it before you file."]
    return "\r\n".join(lines) + "\r\n"


def _split_line(summary: TaxSummary, structure: str) -> str:
    """How the profit is split, or why the package doesn't split it."""
    count = len(summary.partner_shares)
    if not count:
        return summary.no_split_because
    words = set(summary.share_words.values())
    noun = "LLC" if structure == "llc" else "business"
    each = f"each partner holds {EQUAL_SHARES[count]}" if len(words) == 1 and count in EQUAL_SHARES else "shares below"
    return f"A {COUNT_WORDS.get(count, count)}-partner {noun} taxed as a partnership; {each}."


def _filing_lines(summary: TaxSummary) -> list[str]:
    """The forms and questions that fit, or what needs a review. A profit split already says both: see _split_line and
    partner-shares.csv."""
    filing = summary.filing
    if summary.partner_shares:
        return []
    if filing.review:
        review = [] if filing.review == summary.no_split_because else [f"  {filing.review}"]
        return [
            "",
            filing.title,
            *review,
            "  The files are the books as they are: no form is picked, nothing is split.",
        ]
    return ["", filing.title, f"  {filing.forms}", *(f"  [ ] {point}" for point in filing.checklist)]


def _business_year_lines(first: date, last: date) -> list[str]:
    """Said only when the business year is not the calendar year, which 1099-Ks always are."""
    if first.month == 1:
        return []
    return [
        f"Business year: {first:%b} {first.day}, {first.year} to {last:%b} {last.day}, {last.year}.",
        "1099-Ks cover calendar years, so their totals won't match this year's.",
    ]


def _giveaway_lines(giveaways: low_value_cards.Pool, home_tax: sales_tax.TaxRule) -> list[str]:
    """Giving stock away can owe use tax on its purchase price, where there is a sales tax. The app cannot know
    whether tax was paid when the cards were bought, so it asks the accountant instead of booking anything."""
    if not giveaways.cards or not home_tax.percent:
        return []
    return [
        "",
        "For the accountant to confirm",
        f"  {giveaways.cards:,} cards were given away as marketing. Their cost, {fmt(giveaways.cost_cents)},",
        "  is in 6000 Advertising and not in 5000 Cost of Goods Sold.",
        f"  Is {home_tax.state} use tax ({home_tax.percent.normalize():f}% of that cost) due on them? None is booked.",
    ]
