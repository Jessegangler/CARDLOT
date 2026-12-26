"""Sales tax in any state (#431). The businesses, rates and buyers are made up; the figures are worked out by hand."""

import csv
import io
import zipfile
from dataclasses import astuple
from datetime import date

import pytest
from conftest import MICHIGAN_TAX, collect_tax, get_user, lines_by_account, sign_in
from sqlalchemy import delete, select

from cardlot.db import init_db, make_engine, session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import BusinessChoice, BusinessProfile, CardShow, JournalEntry, JournalLine
from cardlot.services import (
    card_shows,
    ledger,
    problems,
    purchases,
    sales,
    sales_tax,
    sales_tax_returns,
    waiting_sales,
    year_end,
)
from cardlot.services.accounts import PaymentMethod

DAY = date(2026, 12, 10)
# 7.25%, on the shipping too, on top at a show, only the cash in a trade, and filed every month.
TEXAS = {
    "state": "TX",
    "files": "month",
    "rates": [{"percent": "7.25", "from_date": "", "place": ""}],
    "shipping_taxed": True,
    "shows_include_tax": False,
    "trade_in_off": True,
}
UNANSWERED = {**TEXAS, "shipping_taxed": None, "shows_include_tax": None, "trade_in_off": None}


@pytest.fixture
def user(session):
    return get_user(session, "test-approver")


def stock(session, user, cost_cents=1500):
    card = purchases.NewCard("TEST card", cost_cents)
    bought = purchases.record_purchase(
        session,
        user,
        entry_date=date(2026, 12, 1),
        reference="TEST stock",
        cards=[card],
        cards_total_cents=cost_cents,
        payment=purchases.Payment(PaymentMethod.BANK),
    )
    return bought.cards[0]


def sell(session, user, state, day=DAY, shipping_cents=500):
    return sales.record_direct_sale(
        session,
        user,
        entry_date=day,
        reference="TEST sale",
        cards=[sales.SoldCard(stock(session, user).id, 4000)],
        payment_method=PaymentMethod.PAYPAL,
        buyer_state=state,
        shipping_cents=shipping_cents,
        post_now=True,
    )


def booked(session, sale):
    return lines_by_account(session.get(JournalEntry, sale.entry_id))


def show(session, **details):
    row = CardShow(client_id="TEST show", name="TEST show", show_date=DAY, start_cash_cents=0, **details)
    session.add(row)
    session.flush()
    return row


def sell_at_show(session, user, at, cents=2000):
    cards = [card_shows.CardToSell(stock(session, user).id)]
    card_shows.sell(session, user, at, card_shows.NewSale("TEST sale", PaymentMethod.SHOW_CASH, cents, cards))
    return at.sales[0]


def trade(session, user, received):
    ours = stock(session, user)
    return purchases.record_trade(
        session,
        user,
        entry_date=DAY,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(ours.id, 10000)],
        cards_in=[purchases.NewCard("TEST theirs", 10000 - received)],
        cash_received_cents=received,
        post_now=True,
    ).entry


def test_a_sale_is_taxed_with_its_shipping_and_refunds_give_that_tax_back(session, user):
    collect_tax(session, TEXAS)
    sale = sell(session, user, "tx")
    # 7.25% of 40.00 + 5.00 is 3.2625
    assert booked(session, sale) == {
        "PayPal": 4826,
        "4000": -4000,
        "4110": -500,
        "2230": -326,
        "5000": 1500,
        "1290": -1500,
    }
    [item] = sale.items
    some = problems.refund_sale(
        session, user, sale_id=sale.id, entry_date=DAY, refunds=[problems.ItemRefund(item.id, 1000)]
    )
    assert lines_by_account(some)["2230"] == 72  # 10.00 of 45.00
    rest = problems.refund_sale(
        session,
        user,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(item.id, 3000)],
        shipping_refund_cents=500,
    )
    assert lines_by_account(rest) == {"4000": 3000, "4110": 500, "2230": 254, "PayPal": -3754}


def test_at_a_show_the_tax_comes_on_top_of_what_is_typed(session, user):
    collect_tax(session, TEXAS)
    at = show(session)
    sold = sell_at_show(session, user, at)
    assert (card_shows.sale_total_cents(sold), sold.tax_cents) == (2145, 145)
    assert card_shows.expected_cash_cents(at) == 2145


def test_a_show_can_have_a_rate_or_a_state_of_its_own(session, user):
    town = {"percent": "9", "from_date": "", "place": "TEST town"}
    collect_tax(session, MICHIGAN_TAX, {**TEXAS, "rates": [*TEXAS["rates"], town]})
    at = show(session)
    card_shows.set_tax_place(session, user, at, "TX", "TEST town")
    assert sell_at_show(session, user, at).tax_cents == 180
    assert [line.tax_state for line in at.sales[0].entry.lines if line.account.code == "2230"] == ["TX"]
    with pytest.raises(BookkeepingError, match="sold or traded"):
        card_shows.set_tax_place(session, user, at, "", "")


def test_only_the_cash_in_a_trade_is_taxed_where_a_trade_in_is_taken_off(session, user):
    collect_tax(session, TEXAS)
    # 20.00 with 7.25% inside is 18.65 and 1.35
    entry = trade(session, user, received=2000)
    assert lines_by_account(entry)["2230"] == -135
    assert lines_by_account(entry)["4000"] == -9865
    assert [line.taxable_cents for line in entry.lines if line.tax_state] == [1865]
    assert "2230" not in lines_by_account(trade(session, user, received=0))


@pytest.mark.parametrize("states", [[], [MICHIGAN_TAX]])
def test_where_the_business_does_not_collect_nothing_is_taxed(session, user, states):
    collect_tax(session, *states)
    session.merge(BusinessProfile(id=1, legal_name="TEST Oregon", state="OR"))
    assert "2230" not in booked(session, sell(session, user, "OR"))
    assert "2230" not in lines_by_account(trade(session, user, received=2000))
    sold = sell_at_show(session, user, show(session))
    assert (card_shows.sale_total_cents(sold), sold.tax_cents) == (2000, 0)


def test_a_rate_that_changes_on_july_1_is_right_on_both_sides(session, user):
    july = {"percent": "7.5", "from_date": "2027-07-01", "place": ""}
    collect_tax(session, {**TEXAS, "rates": [july, *TEXAS["rates"]]})
    assert sell(session, user, "TX", date(2027, 6, 30), 0).tax_cents == 290
    assert sell(session, user, "TX", date(2027, 7, 1), 0).tax_cents == 300


def test_an_invoice_with_the_old_rate_is_not_booked_with_the_new_one(session, user):
    collect_tax(
        session, {**TEXAS, "rates": [*TEXAS["rates"], {"percent": "8", "from_date": "2099-01-01", "place": ""}]}
    )
    fields = waiting_sales.SaleFields("TEST Buyer", "TX", cards=[(stock(session, user).id, 4000)])
    waits = waiting_sales.save(session, user, fields)
    assert waits.total_cents == 4290
    with pytest.raises(BookkeepingError, match="isn't the one on the invoice"):
        waiting_sales.mark_paid(session, user, waits.sale.id, date(2099, 1, 2), post_now=True)


def test_a_question_nobody_answered_stops_the_sale_and_is_never_guessed(session, user):
    collect_tax(session, UNANSWERED)
    assert sell(session, user, "TX", shipping_cents=0).tax_cents == 290
    for attempt in (
        lambda: sell(session, user, "TX"),
        lambda: sell_at_show(session, user, show(session)),
        lambda: trade(session, user, 0),
    ):
        with pytest.raises(BookkeepingError, match="Check with your state or accountant"):
            attempt()


def test_settings_keep_what_is_booked(session, user):
    michigan, texas = (
        sales_tax.StateTax(**{**each, "rates": [sales_tax.Rate(**rate) for rate in each["rates"]]})
        for each in (MICHIGAN_TAX, TEXAS)
    )
    sell(session, user, "MI")
    assert sales_tax.save(session, user, [michigan, texas]) == sales_tax.states(session)
    with pytest.raises(BookkeepingError, match="add a rate of 0"):
        sales_tax.save(session, user, [texas])
    for wrong in ("725", "abc", "-1", "NaN", "7.12345"):
        with pytest.raises(BookkeepingError):
            sales_tax.save(session, user, [michigan, sales_tax.StateTax("TX", "month", [sales_tax.Rate(wrong)])])


def test_changing_a_draft_keeps_the_state_of_its_tax(session):
    collect_tax(session, MICHIGAN_TAX, TEXAS)
    sale = sell(session, get_user(session, "test-approver"), "TX")
    draft = session.get(JournalEntry, sale.entry_id)
    draft.status = "draft"
    lines = [ledger.LineInput(line.account_id, line.debit_cents, line.credit_cents) for line in draft.lines]
    approver = get_user(session, "test-approver")
    ledger.update_draft(session, approver, draft, entry_date=DAY, reference="TEST changed", lines=lines)
    assert {line.tax_state for line in draft.lines if line.account.code == "2230"} == {"TX"}


@pytest.mark.parametrize(
    ("name", "charged", "kept"),
    [("JLJCARDLOT LLC", False, True), ("TEST Renamed", True, True), ("TEST Other", False, False)],
)
def test_the_update_gives_todays_answers_to_the_existing_business_only(tmp_path, client, name, charged, kept):
    """An older database: the new columns and the answers aren't there yet."""
    engine = make_engine(f"sqlite:///{tmp_path / 'test.db'}")
    with session_scope(client.app.state.session_factory) as db:
        db.execute(delete(BusinessChoice))
        db.merge(BusinessProfile(id=1, legal_name=name))
        if charged:
            collect_tax(db, MICHIGAN_TAX)
            sell(db, get_user(db, "test-approver"), "MI")
            db.execute(delete(BusinessChoice))
    with engine.begin() as connection:
        for column in ("tax_state", "taxable_cents"):
            connection.exec_driver_sql(f"ALTER TABLE journal_lines DROP COLUMN {column}")
        before = connection.exec_driver_sql("SELECT debit_cents, credit_cents FROM journal_lines").all()
    init_db(engine)
    with session_scope(client.app.state.session_factory) as db:
        row = db.get(BusinessChoice, "sales_tax")
        assert (row.value if row else None) == ([MICHIGAN_TAX] if kept else None)
        lines = db.scalars(select(JournalLine)).all()
        assert [(line.debit_cents, line.credit_cents) for line in lines] == before
        assert {line.tax_state for line in lines if line.account.code == "2230"} == ({"MI"} if charged else set())


def test_the_settings_and_the_tax_of_a_day_over_http(client):
    headers = sign_in(client, "test-approver")
    url = "/api/business/sales-tax"
    saved = client.put(url, json=[MICHIGAN_TAX, UNANSWERED], headers=headers)
    assert saved.json() == {"home_state": "MI", "states": [MICHIGAN_TAX, UNANSWERED]}
    [michigan, texas] = client.get(f"{url}/on/2026-12-10", headers=headers).json()["rules"]
    assert (michigan["percent"], texas["percent"], texas["shipping_taxed"]) == (6, 7.25, None)
    accountant = sign_in(client, "test-accountant")
    assert client.put(url, json=[], headers=accountant).status_code == 403


def test_a_return_per_state_and_filing_period(session, user):
    """7.25%, shipping taxed, filed every month. December, in cents:

    TX sale 4000 + 500 shipping, tax 326; the same one refunded in January; a trade with 2000 cash, 1865 and 135 tax.
    MI sale 4000, tax 240, its 500 shipping not taxed. An OH sale of 4000 with 500 shipping is taxed nowhere.
    """
    collect_tax(session, TEXAS, MICHIGAN_TAX)
    refunded = sell(session, user, "TX")
    sell(session, user, "MI")
    sell(session, user, "OH")
    trade(session, user, received=2000)
    problems.cancel_sale(session, user, sale_id=refunded.id, entry_date=date(2027, 1, 5), post_now=True)

    def figures(state, period):
        return astuple(sales_tax_returns.sales_tax_return(session, state, period))[2:]

    assert figures("TX", "2026-12") == (4500 + 1865, 8000, 1000, 326 + 135, 461)
    assert figures("TX", "2027-01") == (-4500, 0, 0, -326, 135)
    assert figures("MI", "2026-Q4") == (4000, 8000, 1500, 240, 240)

    sales_tax_returns.pay_sales_tax(
        session, user, entry_date=date(2027, 1, 20), state="TX", period="2026-12", amount_cents=461
    )
    assert figures("TX", "2027-01")[-1] == -326 and figures("MI", "2027-Q1")[-1] == 240

    package = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, 2026, None)))
    rows = list(csv.reader(io.StringIO(package.read("sales-tax.csv").decode())))[1:]
    assert [row[0] for row in rows] == ["TX"] * 12 + ["MI"] * 4
    assert rows[11] == ["TX", "2026-12", "63.65", "80.00", "10.00", "4.61", "4.61"]


def test_a_business_without_sales_tax_has_no_tax_file(session, user):
    collect_tax(session)
    package = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, 2026, None)))
    assert "sales-tax.csv" not in package.namelist()
    assert "sales tax" not in package.read("READ-ME-FIRST.txt").decode().lower()


@pytest.mark.parametrize("wrong", ["2026-Q5", "2026-Q0", "2026-13", "soon", ""])
def test_a_period_that_does_not_exist(wrong):
    with pytest.raises(BookkeepingError, match="not a month, quarter or year"):
        sales_tax_returns.period_bounds(wrong)
