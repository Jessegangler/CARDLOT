"""Moving off Xero and the Google Sheet (B10 D). Every workbook here is built in the test: synthetic only."""

import io
from datetime import date, datetime

import pytest
from conftest import account_id, get_user
from openpyxl import Workbook
from test_ebay_payouts import CASE_1

from cardlot.config import Settings
from cardlot.errors import BookkeepingError, ImportRefused
from cardlot.imports.spreadsheet import xlsx_rows
from cardlot.manage import backup_database
from cardlot.models import Account, AccountKind, CardStatus, Channel, EntryStatus
from cardlot.services import ebay_payouts, feeds, go_live, ledger, reports, statements
from cardlot.services.completed_sales import latest_sale
from cardlot.services.uploads import import_upload

POSTED = datetime(2026, 12, 19, 12, 0)


def workbook_bytes(rows):
    book = Workbook()
    for row in rows:
        book.active.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def journal_report(*journals):
    rows = [
        ["Journal Report"],
        ["TEST LLC"],
        ["For the period"],
        [],
        ["Date", "Journal ID", "Account Code", "Account", "Debit", "Credit", "Posted Date", "Posted By"],
        [],
    ]
    for journal_id, title, day, lines in journals:
        rows.append([f"ID {journal_id} {title}"])
        rows += [[day, journal_id, code, name, debit, credit, POSTED, "TEST"] for code, name, debit, credit in lines]
        rows += [["Total", None, None, None, 0, 0], []]
    return xlsx_rows(workbook_bytes(rows))


PAYOUT_JOURNAL = (
    231,
    "eBay Payout TEST-PAYOUT-1",
    datetime(2026, 12, 15),
    [
        (None, "JLJCARDLOT LLC", 41.03, 0),
        ("4000", "Sale of Goods", 0, 50.0),
        ("4110", "eBay Shipping Income", 0, 5.63),
        ("6041", "eBay Selling Fees", 8.19, 0),
        ("5300", "Shipping & Postage Expense", 6.41, 0),
    ],
)
CASH_JOURNAL = (
    11,
    "Cash out",
    datetime(2026, 4, 11),
    [("1281", "Cash on Hand", 500.0, 0), (None, "JLJCARDLOT LLC", 0, 500.0)],
)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def test_xero_history_imports_locked_and_balanced(session, approver):
    result = go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL, CASH_JOURNAL))
    assert (result.journals, result.lines, result.added_accounts) == (2, 7, ["1281 Cash on Hand"])
    assert not session.get(Account, account_id(session, "1281")).active
    debits, credits = statements.trial_balance(session, date(2026, 12, 31)).amounts("Total")
    assert debits == credits
    assert reports.net_profit_cents(session, date(2026, 1, 1), date(2026, 12, 31)) == 5000 + 563 - 819 - 641
    with pytest.raises(ImportRefused, match="already imported"):
        go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL))


def test_xero_history_outside_the_dates_given_is_refused(session, approver):
    report = journal_report(PAYOUT_JOURNAL, CASH_JOURNAL)
    with pytest.raises(ImportRefused, match="Apr 11, 2026 to Dec 15, 2026, outside the dates you gave"):
        go_live.import_xero_journals(session, approver, report, (date(2026, 6, 1), date(2026, 12, 31)))
    result = go_live.import_xero_journals(session, approver, report, (date(2026, 1, 1), date(2026, 12, 31)))
    assert (result.first_date, result.last_date) == (date(2026, 4, 11), date(2026, 12, 15))


def test_xero_history_waits_for_a_chart_of_accounts(session, approver):
    for account in session.query(Account).all():
        session.delete(account)
    session.flush()
    with pytest.raises(ImportRefused, match="chart of accounts is empty"):
        go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL))


def test_a_deleted_account_gets_its_kind_from_the_chart_or_is_asked(session, approver):
    """Another business's chart can use 6xx for assets, so the first digit alone says nothing (#589)."""
    session.query(Account).delete()
    session.add_all(
        Account(code=code, name=name, kind=kind)
        for code, name, kind in [
            ("610", "TEST Receivables", AccountKind.ASSET),
            ("630", "TEST Inventory", AccountKind.ASSET),
            ("800", "TEST Payables", AccountKind.LIABILITY),
            ("880", "TEST Draws", AccountKind.CAPITAL),
        ]
    )
    session.flush()
    lines = [("631", "TEST Old stock", 25.0, 0), ("800", "TEST Payables", 0, 25.0)]
    go_live.import_xero_journals(session, approver, journal_report((1, "Start", datetime(2026, 1, 5), lines)))
    assert session.query(Account).filter_by(code="631").one().kind == AccountKind.ASSET

    lines = [("850", "TEST Old loan", 0, 25.0), ("630", "TEST Inventory", 25.0, 0)]
    with pytest.raises(ImportRefused, match="850 TEST Old loan.*can't tell what kind"):
        go_live.import_xero_journals(session, approver, journal_report((2, "Loan", datetime(2026, 1, 6), lines)))


def test_xero_history_is_read_only(session, approver):
    go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL))
    entry = ledger_entries(session)[0]
    assert entry.status == EntryStatus.LOCKED
    with pytest.raises(BookkeepingError, match="came over from another program"):
        ledger.reverse_entry(session, approver, entry, date(2026, 12, 20))


def test_unbalanced_journal_refuses_everything(session, approver):
    bad = (5, "TEST", datetime(2026, 5, 1), [("6030", "Bank Fees", 1.0, 0), (None, "JLJCARDLOT LLC", 0, 0.99)])
    with pytest.raises(ImportRefused, match="do not balance"):
        go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL, bad))
    assert ledger_entries(session) == []


def test_payout_already_in_xero_is_refused(session, approver):
    go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL))
    with pytest.raises(ImportRefused, match="already in the history"):
        ebay_payouts.import_ebay_file(session, approver, CASE_1)


def test_longer_payout_id_in_xero_does_not_block_a_shorter_one(session, approver):
    _, _, day, lines = PAYOUT_JOURNAL
    go_live.import_xero_journals(session, approver, journal_report((232, "eBay Payout TEST-PAYOUT-10", day, lines)))
    assert ebay_payouts.import_ebay_file(session, approver, CASE_1)


def test_bank_line_matches_xero_history(session, approver):
    go_live.import_xero_journals(session, approver, journal_report(PAYOUT_JOURNAL))
    feeds.import_bank_file(
        session,
        approver,
        '"Date","Description","Comments","Check Number","Amount","Balance"\n"12/16/2026","EBAY TEST","","","$41.03",""\n',
    )
    assert feeds.approve_suggested_matches(session, approver, account_id(session, "JLJCARDLOT LLC")) == 1


def test_inventory_sheet_cards_and_statuses(session, approver):
    go_live.import_xero_journals(
        session,
        approver,
        journal_report(
            (
                1,
                "TEST cards",
                datetime(2026, 3, 17),
                [("1290", "Card Inventory", 15.0, 0), (None, "JLJCARDLOT LLC", 0, 15.0)],
            )
        ),
    )
    header = [
        "Card Details ",
        " Details ",
        "Purchase Date ",
        "Purchase Price",
        "Price after fees ",
        "Listed Date ",
        "Listed Price",
        "Sold Date",
        "Sold Price",
    ]
    rows = xlsx_rows(
        workbook_bytes(
            [
                header,
                ["TEST Hold", "TEST lot", datetime(2026, 3, 17), 5.0, 5.0, None, None, None, None],
                ["TEST Listed", "TEST lot", datetime(2026, 3, 17), 10.0, 10.0, datetime(2026, 4, 1), 20.0, None, None],
                ["TEST Sold", "TEST lot", datetime(2026, 3, 17), 2.0, 2.0, "NA", "NA", datetime(2026, 5, 1), 9.0],
                ["TEST Lost", "TEST lot", datetime(2026, 3, 17), 3.0, 3.0, None, None, datetime(2026, 5, 1), 0],
                [None] * 9,
            ]
        )
    )
    result = go_live.import_inventory_sheet(session, approver, rows)
    assert (result.cards, result.unsold_cost_cents, result.books.difference_cents) == (4, 1500, 0)
    from cardlot.models import Card

    statuses = {card.description: card.status for card in session.query(Card)}
    assert statuses == {
        "TEST Hold": CardStatus.HOLD,
        "TEST Listed": CardStatus.LISTED,
        "TEST Sold": CardStatus.SOLD,
        "TEST Lost": CardStatus.LOST,
    }
    with pytest.raises(ImportRefused, match="nothing to fill in"):
        go_live.import_inventory_sheet(session, approver, rows)


FULL_HEADER = [
    "Card Details ",
    " Details ",
    "Purchase Date ",
    "Purchase Price",
    "Price after fees ",
    "Listed Date ",
    "Listed Price",
    "Sold Date",
    "Sold Price",
    "Sold Price After Fee",
    "Profit (+/-)",
    None,
]


def full_sheet():
    bought, listed, sold = datetime(2026, 3, 17), datetime(2026, 4, 1), datetime(2026, 5, 1)
    return [
        FULL_HEADER,
        ["TEST Sold", "TEST lot", bought, 2.0, 2.0, listed, 10.0, sold, 9.0, 7.5, 5.5, None],
        ["TEST Traded", "TEST lot", bought, 2.0, 2.0, None, None, sold, 4.0, 4.0, 2.0, "traded in at TEST shop"],
        ["TEST Lost", "TEST lot", bought, 3.0, 3.0, listed, 8.0, sold, 8.0, 6.0, -3.0, "lost in mail"],
        ["TEST Listed", "TEST lot", bought, 1.0, 1.0, listed, 5.5, None, None, None, None, None],
        ["TEST Slip", "TEST lot", bought, 1.0, 1.0, listed, ".", None, None, None, None, None],
    ]


def sheet_history(session):
    from cardlot.models import Card

    return {
        card.description: (card.status, card.sold_channel, card.sheet_sold_price_cents, card.sheet_sold_net_cents)
        for card in session.query(Card)
    }


FULL_SHEET_HISTORY = {
    "TEST Sold": (CardStatus.SOLD, None, 900, 750),
    "TEST Traded": (CardStatus.SOLD, Channel.TRADE, 400, 400),
    "TEST Lost": (CardStatus.LOST, None, None, None),
    "TEST Listed": (CardStatus.LISTED, None, None, None),
    "TEST Slip": (CardStatus.LISTED, None, None, None),
}


def test_the_sheet_keeps_its_sales_and_listed_prices(session, approver):
    from cardlot.models import Card

    go_live.import_inventory_sheet(session, approver, xlsx_rows(workbook_bytes(full_sheet())))
    assert sheet_history(session) == FULL_SHEET_HISTORY
    prices = {card.description: card.listed_price_cents for card in session.query(Card)}
    assert prices["TEST Listed"] == 550 and prices["TEST Slip"] is None


def test_the_sheet_again_fills_in_blanks_and_adds_nothing(session, approver):
    from cardlot.models import Card

    rows = xlsx_rows(workbook_bytes(full_sheet()))
    go_live.import_inventory_sheet(session, approver, rows)
    # As an install from before the sale history was kept, with one title and one price edited since.
    for card in session.query(Card):
        card.sheet_sold_date = card.sheet_sold_price_cents = card.sheet_sold_net_cents = None
        card.sold_channel = None
        card.listed_price_cents = 700 if card.description == "TEST Listed" else None
        if card.description == "TEST Lost":
            card.status = CardStatus.SOLD
        if card.description == "TEST Slip":
            card.description = "TEST Slip, new title"
    session.flush()

    result = go_live.import_inventory_sheet(session, approver, rows)
    assert (result.updated, result.not_matched, session.query(Card).count()) == (3, 1, 5)
    history = sheet_history(session)
    history["TEST Slip"] = history.pop("TEST Slip, new title")
    assert history == FULL_SHEET_HISTORY
    assert session.query(Card).filter_by(description="TEST Listed").one().listed_price_cents == 700


def test_the_sheet_again_leaves_cards_sold_in_the_app_alone(session, approver):
    from cardlot.models import Card

    rows = full_sheet()
    go_live.import_inventory_sheet(session, approver, xlsx_rows(workbook_bytes(rows)))
    card = session.query(Card).filter_by(description="TEST Listed").one()
    card.status, card.sold_channel, card.listed_price_cents = CardStatus.SOLD, Channel.EBAY, None
    session.flush()
    rows[4][7:10] = [datetime(2026, 6, 1), 5.0, 4.0]
    go_live.import_inventory_sheet(session, approver, xlsx_rows(workbook_bytes(rows)))
    assert (card.listed_price_cents, card.sheet_sold_date, card.sold_channel) == (550, None, Channel.EBAY)


def test_backup_copies_the_database(tmp_path):
    from cardlot.db import init_db, make_engine

    db_path = tmp_path / "cardlot.db"
    init_db(make_engine(f"sqlite:///{db_path}"))
    settings = Settings(
        data_dir=tmp_path,
        db_url=f"sqlite:///{db_path}",
    )
    copy = backup_database(settings)
    assert copy.exists() and copy.parent == tmp_path / "backups"


def ledger_entries(session):
    from cardlot.models import JournalEntry

    return session.query(JournalEntry).all()


def test_the_sheets_lots_ignore_capitals(session, approver):
    from cardlot.models import Card

    sheet = full_sheet()
    sheet[2][1] = "TEST LOT"
    go_live.import_inventory_sheet(session, approver, xlsx_rows(workbook_bytes(sheet)))
    assert {card.lot for card in session.query(Card)} == {"TEST lot"}


def card_named(session, description):
    from cardlot.models import Card

    return session.query(Card).filter_by(description=description).one()


def detailed_sheet():
    bought, listed, sold = datetime(2026, 3, 17), datetime(2026, 4, 1), datetime(2026, 5, 1)
    note = "lost in mail but returned, so re listed"
    return [
        FULL_HEADER,
        [
            "2025 Topps Chrome - Mike Trout #7 /99",
            "TEST",
            bought,
            20.0,
            23.5,
            listed,
            50.0,
            sold,
            40.0,
            33.0,
            9.5,
            None,
        ],
        ["TEST slip", "TEST", bought, 20.0, 5.0, None, None, None, None, None, None, None],
        ["TEST back", "TEST", bought, 5.0, 5.0, listed, 10.0, sold, 0.0, 0.0, 0.0, note],
    ]


def test_the_sheet_fills_in_fees_notes_and_the_titles_details(session, approver):
    go_live.import_inventory_sheet(session, approver, detailed_sheet())
    trout, slip, back = (card_named(session, row[0]) for row in detailed_sheet()[1:])
    assert (trout.cost_cents, trout.purchase_fees_cents) == (2000, 350)
    assert (trout.player, trout.sport, trout.set_name, trout.print_run) == ("Mike Trout", "Baseball", "Chrome", "/99")
    sale = latest_sale(session, trout)
    assert (sale.cost_cents, sale.profit_before_fees_cents, sale.profit_cents) == (2350, 2000, 950)
    # Fees never make a card cheaper.
    assert (slip.cost_cents, slip.purchase_fees_cents, latest_sale(session, slip)) == (2000, None, None)
    assert (back.status, back.sheet_sold_date, back.notes) == (CardStatus.LISTED, None, detailed_sheet()[3][11])


def test_the_sheet_again_keeps_what_a_person_typed(session, approver):
    go_live.import_inventory_sheet(session, approver, detailed_sheet())
    trout = card_named(session, detailed_sheet()[1][0])
    trout.player, trout.set_name, trout.purchase_fees_cents, trout.purchase_date = "TEST typed", "", None, None
    trout.listed_price_cents = 0
    session.flush()
    result = go_live.import_inventory_sheet(session, approver, detailed_sheet())
    assert (result.updated, result.cards) == (1, 3)
    assert (trout.player, trout.set_name, trout.purchase_fees_cents) == ("TEST typed", "Chrome", 350)
    assert (trout.purchase_date, trout.listed_price_cents) == (date(2026, 3, 17), 0)


def test_the_sheet_again_leaves_the_tick_boxes_alone(session, approver):
    rows = detailed_sheet()
    rows[1][0] = "2025 Topps Chrome - Mike Trout #7 RC Auto"
    go_live.import_inventory_sheet(session, approver, rows)
    trout = card_named(session, rows[1][0])
    assert (trout.is_rookie, trout.is_autographed) == (True, True)
    trout.is_rookie = False
    session.flush()
    with pytest.raises(ImportRefused, match="nothing to fill in"):
        go_live.import_inventory_sheet(session, approver, rows)
    trout.notes, trout.lot = "", ""
    session.flush()
    assert go_live.import_inventory_sheet(session, approver, rows).updated == 1
    assert (trout.is_rookie, trout.is_autographed, trout.lot) == (False, True, "TEST")


def test_the_sheet_as_csv_reads_the_same(session, approver):
    text = (
        "Card Details , Details ,Purchase Date ,Purchase Price,Price after fees ,Listed Date ,Listed Price,Sold Date,"
        "Sold Price,Sold Price After Fee,Profit (+/-),\n"
        '2025 Topps Chrome - Mike Trout #7,TEST,3/17/2026,"$1,020.00","$1,023.50",NA,NA,5/1/2026,$40.00,$33.00,,TEST note\n'
        "TEST slip,TEST,3/17/2026,$2.00,,.,.,.,,,,\n"
    )
    upload = import_upload(session, approver, text.encode(), "sheet.csv", None)
    assert upload.kind == "inventory_sheet" and upload.summary.startswith("2 cards")
    trout = card_named(session, "2025 Topps Chrome - Mike Trout #7")
    assert (trout.cost_cents, trout.purchase_fees_cents, trout.sheet_sold_date) == (102000, 350, date(2026, 5, 1))
    assert trout.notes == "TEST note"
    assert card_named(session, "TEST slip").status == CardStatus.HOLD
