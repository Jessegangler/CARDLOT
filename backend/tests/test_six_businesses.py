"""The six made-up businesses (#442) run through CARDLOT, each from an empty one to its year-end package, and every
figure is held against its expected.json, which was worked out by hand.

This takes about a minute and is not part of the full run: ``pytest -m six_businesses``. GitHub runs it for changes in
the "Beta 2" milestone (.github/workflows/six-businesses.yml), and we run it before a customer gets a new version.

What CARDLOT can't do yet is an expected failure with its issue number. Once it can, that test fails until its line is
taken out of ``NOT_YET``.
"""

import json
import re

import pytest
from made_up_month import PILES, Business
from sqlalchemy import func, select
from test_made_up_businesses import BUSINESSES, cents, read_json

from cardlot.models import Card, CardStatus, SalePileItem

pytestmark = pytest.mark.six_businesses

BOOKS = "/api/bookkeeping"
SHOWS_AND_PILES = "#442: at a card show nobody can say which pile the cards came from, so they cost nothing"
NOT_YET = {
    ("texas_couple", figure): SHOWS_AND_PILES
    for figure in ("cost_of_sold_cents", "profit_cents", "cards_left", "cost_left_cents", "owner_shares_cents")
}
OURS = ("jesse", "jaren", "lucas", "jlj", "michigan", "one third", "1/3")
FEES = ("6040", "6041", "6042")
SALES, COMMISSION, SHIPPING_PAID_BY_BUYERS, COST_OF_SOLD = "4000", "4010", "4110", "5000"


@pytest.fixture(scope="module")
def done(tmp_path_factory):
    """Each business is run once, and what its tests look at is kept."""
    kept = {}

    def run(name):
        if name not in kept:
            with pytest.MonkeyPatch.context() as patch:
                patch.setattr("cardlot.leaked_passwords.have_i_been_pwned", lambda _prefix: "")
                business = Business(name, tmp_path_factory.mktemp("six") / name)
                business.run()
                kept[name] = business, figures(business)
        return kept[name]

    return run


def figures(business):
    """The figures of expected.json, as CARDLOT has them: from its year-end package where that says them."""
    tables = business.tables = business.end_the_year()
    booked = {row[0]: cents(row[2]) for row in tables["profit-and-loss.csv"][4:] if row[0]}
    [profit] = [cents(row[2]) for row in tables["profit-and-loss.csv"] if row[1:2] == ["Net Income"]]
    taken_out = [SALES, COMMISSION, SHIPPING_PAID_BY_BUYERS, COST_OF_SOLD, *FEES]
    [cost_left] = [cents(row[3]) for row in tables["unsold-inventory.csv"] if row[1:2] == ["Total"]]
    account = business.accounts[business.main_account["name"]]
    bank = business.ask("GET", f"{BOOKS}/accounts/{account}/reconcile")
    sign = -1 if business.main_account["kind"] == "credit card" else 1
    lines = [
        line["amount_cents"] for line in business.ask("GET", f"{BOOKS}/feed-lines", params={"account_id": account})
    ]
    shares = {row[0]: cents(row[2]) for row in tables.get("partner-shares.csv", [])[1:] if row[0] != "Total"}
    in_piles = sum(pile["cards"] for pile in business.ask("GET", PILES)["piles"])
    [[in_stock]] = business.rows(select(func.sum(Card.group_count)).where(Card.status != CardStatus.SOLD))
    return {
        "sales_cents": booked.get(SALES, 0),
        "commission_cents": booked.get(COMMISSION, 0),
        "shipping_charged_cents": booked.get(SHIPPING_PAID_BY_BUYERS, 0),
        "cost_of_sold_cents": booked[COST_OF_SOLD],
        "fees_cents": sum(booked.get(code, 0) for code in FEES),
        "expenses_cents": sum(amount for code, amount in booked.items() if code not in taken_out),
        "profit_cents": profit,
        "sales_tax_cents": sum(cents(row[5]) for row in tables.get("sales-tax.csv", [])[1:]),
        "cards_sold": cards_sold(business),
        "cards_left": in_piles + in_stock,
        "cost_left_cents": cost_left,
        "owner_shares_cents": shares,
        "lines": len(lines),
        "money_in_cents": sum(line for line in lines if line > 0),
        "money_out_cents": -sum(line for line in lines if line < 0),
        "closing_cents": bank["book_balance_cents"] * sign,
        "unmatched_lines": len(bank["unmatched_lines"]),
        "cash_box_closing_cents": on_the_balance_sheet(tables, "1280"),
        "owed_to_consignors_cents": on_the_balance_sheet(tables, "2240"),
    }


def on_the_balance_sheet(tables, code):
    return sum(cents(row[2]) for row in tables["balance-sheet.csv"] if row[0] == code)


def cards_sold(business):
    """The ones on Performance, traded ones too, and those sold by count."""
    month = {"date_from": business.first_day, "date_to": business.last_day}
    [[by_count]] = business.rows(select(func.sum(SalePileItem.count - SalePileItem.returned)))
    return len(business.ask("GET", "/api/performance/sales", params=month)) + (by_count or 0)


def answers(name):
    """What expected.json says, by the same names as ``figures``."""
    expected = read_json(name, "expected.json")
    found = expected["month"] | expected["end_of_month"] | expected["statement"]
    found = {key: value for key, value in found.items() if key not in ("cards_bought", "bought_cost_cents")}
    shares = expected["owner_shares_cents"] or {}
    return found | {
        "unmatched_lines": 0,
        "owner_shares_cents": shares if len(shares) > 1 else {},  # one owner: nothing is split, the profit is theirs
        "cash_box_closing_cents": expected.get("cash_box_closing_cents", 0),
        "owed_to_consignors_cents": sum(expected.get("owed_to_consignors_cents", {}).values()),
    }


def every_figure():
    found = []
    for name in BUSINESSES:
        for figure in answers(name):
            why = NOT_YET.get((name, figure))
            marks = [pytest.mark.xfail(strict=True, reason=why, raises=AssertionError)] if why else []
            found.append(pytest.param(name, figure, marks=marks, id=f"{name}-{figure}"))
    return found


@pytest.mark.parametrize(("name", "figure"), every_figure())
def test_from_empty_to_the_year_end_package_with_the_right_figures(done, name, figure):
    _business, found = done(name)
    assert found[figure] == answers(name)[figure]


@pytest.mark.parametrize("name", BUSINESSES)
def test_nothing_of_ours_shows(done, name):
    """Our names, Michigan and a split in thirds, in every table of the package and on every page's own words."""
    business, _found = done(name)
    package = " ".join(
        business.package.read(file).decode("utf-8-sig").lower()
        for file in business.package.namelist()
        if file.endswith((".csv", ".txt")) and "/" not in file
    )
    settings = [business.ask("GET", path) for path in ("/api/business", "/api/business/sales-tax", f"{BOOKS}/accounts")]
    said = package + json.dumps(settings).lower()
    assert [word for word in OURS if re.search(rf"\b{word}", said)] == []


def test_the_accountant_sees_the_drive_and_the_refund(done):
    drives = done("california_four")[0].tables["mileage-log.csv"]
    assert ["2026-06-21", "Arlo TEST"] in [row[:2] for row in drives]
    changes = done("new_york_big")[0].tables["refunds-and-returns.csv"][1:]
    assert {row[0] for row in changes} == {"2026-06-29"}
    assert (sum(cents(row[7]) for row in changes), sum(cents(row[9]) for row in changes)) == (5500, 3000)


@pytest.mark.xfail(strict=True, reason="#434: no list of contractors and what each was paid in the year")
def test_the_contractor_of_the_shop_is_on_the_list_for_a_1099(done):
    """$1,800.00 before November and $450.00 in it is over the $2,000 of 2026."""
    tables = done("oregon_shop")[0].tables
    assert [row for table in tables.values() for row in table if "Moss TEST" in row and "2,250.00" in row]
