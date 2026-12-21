"""Dashboard figures (B11): cash in and out by month, profit, sales by channel and the watchlist."""

from datetime import date

from conftest import account_id, get_user, sign_in

from cardlot.models import Channel, EntrySource, FeedLine, FeedLineStatus
from cardlot.services import ledger
from cardlot.services.dashboard import dashboard, sales_by_channel

TODAY = date(2026, 12, 21)


def post(db, day, debit, credit, cents, channel=Channel.NONE):
    approver = get_user(db, "test-approver")
    entry = ledger.create_draft(
        db,
        approver,
        entry_date=day,
        reference="test",
        source=EntrySource.MANUAL,
        lines=[
            ledger.LineInput(account_id=account_id(db, debit), debit_cents=cents),
            ledger.LineInput(account_id=account_id(db, credit), credit_cents=cents),
        ],
    )
    entry.channel = channel
    ledger.post_entry(db, approver, entry)


def test_dashboard_figures(session):
    post(session, date(2026, 12, 5), "JLJCARDLOT LLC", "4000", 10_000, Channel.EBAY)  # a sale, this month
    post(session, date(2026, 11, 2), "JLJCARDLOT LLC", "4000", 4_000, Channel.WHATNOT)  # a sale, last month
    post(session, date(2026, 12, 6), "6041", "JLJCARDLOT LLC", 1_500)  # eBay fees paid
    post(session, date(2026, 12, 7), "5000", "1290", 3_000)  # cost of the card sold: no money moves
    post(session, date(2026, 5, 1), "JLJCARDLOT LLC", "4000", 99_999)  # too old for the cash chart

    figures = dashboard(session, TODAY)

    assert [month.month for month in figures.cash_flow] == [f"2026-{m:02d}" for m in range(7, 13)]
    assert (figures.cash_flow[-1].money_in_cents, figures.cash_flow[-1].money_out_cents) == (10_000, 1_500)
    assert figures.cash_flow[-2].money_in_cents == 4_000

    month = figures.profit_this_month
    assert (month.income_cents, month.cost_of_sales_cents, month.expenses_cents) == (10_000, 3_000, 1_500)
    assert month.net_profit_cents == 5_500
    assert figures.profit_year_to_date.income_cents == 113_999

    assert figures.sales_by_channel == {"ebay": 10_000, "whatnot": 4_000, "direct": 0, "in_person": 0}

    watch = {account.code: (account.month_cents, account.ytd_cents) for account in figures.watchlist}
    assert watch["1290"] == (-3_000, -3_000)
    assert watch["4000"] == (10_000, 113_999)


def add_line(db, account, day, amount_cents, status=FeedLineStatus.UNMATCHED):
    db.add(
        FeedLine(
            account_id=account_id(db, account),
            line_date=day,
            description="test line",
            amount_cents=amount_cents,
            dedup_key=f"{account}|{day}|{amount_cents}|{status}",
            status=status,
        )
    )
    db.flush()


def test_reconcile_tasks_list_every_money_account(session):
    add_line(session, "JLJCARDLOT LLC", date(2026, 12, 1), 100)
    add_line(session, "JLJCARDLOT LLC", date(2026, 12, 2), 200)
    add_line(session, "JLJCARDLOT LLC", date(2026, 12, 3), 300, FeedLineStatus.RECONCILED)

    tasks = dashboard(session, TODAY).reconcile_tasks

    assert tasks[0].name == "JLJCARDLOT LLC" and tasks[0].lines_to_reconcile == 2
    assert tasks[0].account_id == account_id(session, "JLJCARDLOT LLC")
    others = {task.name: task.lines_to_reconcile for task in tasks[1:]}
    assert others and set(others.values()) == {0}  # PayPal, Venmo, cash: listed with nothing to do


def test_reconcile_tasks_preview_the_oldest_three_lines(session):
    for day in (5, 1, 4, 2, 3):
        add_line(session, "JLJCARDLOT LLC", date(2026, 12, day), day * 100)

    (task, *others) = dashboard(session, TODAY).reconcile_tasks

    assert task.lines_to_reconcile == 5
    assert [(line.line_date.day, line.amount_cents) for line in task.first_lines] == [(1, 100), (2, 200), (3, 300)]
    assert all(other.first_lines == [] for other in others)


def test_sales_overview_by_channel_for_any_dates(client):
    headers = sign_in(client, "test-approver")
    url = "/api/bookkeeping/sales"
    sales = client.get(url, params={"date_from": "2026-01-01", "date_to": "2026-12-31"}, headers=headers)
    assert sales.json()["by_channel"] == {"ebay": 0, "whatnot": 0, "direct": 0, "in_person": 0}

    backwards = client.get(url, params={"date_from": "2026-12-31", "date_to": "2026-01-01"}, headers=headers)
    assert backwards.status_code == 422


def test_sales_by_channel_keeps_to_the_dates(session):
    post(session, date(2026, 12, 5), "JLJCARDLOT LLC", "4000", 10_000, Channel.EBAY)
    post(session, date(2026, 11, 2), "JLJCARDLOT LLC", "4000", 4_000, Channel.EBAY)

    assert sales_by_channel(session, date(2026, 12, 1), date(2026, 12, 31))["ebay"] == 10_000
