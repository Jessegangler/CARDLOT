"""The six made-up businesses (#442) agree with themselves: the answers follow from the files.

This reads each business's own layout by hand and uses no part of CARDLOT, so it can later check the importer and the
books without sharing their mistakes. It does not run a business through the app yet.
"""

import csv
import importlib.util
import json
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from functools import cache
from pathlib import Path

import pytest
from openpyxl import load_workbook

# In the app's own data, because Settings › Beta testing loads the same files (#475).
ROOT = Path(__file__).parents[1] / "cardlot" / "data" / "made_up_businesses"
BUSINESSES = sorted(path.name for path in ROOT.iterdir() if (path / "about.json").exists())


def cents(value: object) -> int:
    """Any way these files write money: 62, "$1,234.50", "(40.00)", "-$80.00", "N/A" or nothing."""
    text = str(value if value is not None else "").replace("$", "").replace(",", "").strip()
    if text in ("", "N/A"):
        return 0
    if text.startswith("("):
        text = "-" + text.strip("()")
    return int((Decimal(text) * 100).to_integral_value(ROUND_HALF_UP))


def half_up(value: Decimal) -> int:
    return int(value.to_integral_value(ROUND_HALF_UP))


def read_json(name: str, file: str) -> dict:
    return json.loads((ROOT / name / file).read_text(encoding="utf-8"))


def read_csv(path: Path) -> list[list[str]]:
    with path.open(newline="", encoding="utf-8-sig") as source:
        return list(csv.reader(source))


@cache
def inventory_path(name: str, scratch: Path) -> Path:
    """The inventory file, built into `scratch` for the businesses whose file is generated."""
    builder = ROOT / name / "inventory.py"
    if not builder.exists():
        return ROOT / name / "inventory.csv"
    spec = importlib.util.spec_from_file_location(f"made_up_{name}", builder)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    folder = scratch / name
    folder.mkdir()
    return module.build(folder)


@pytest.fixture(scope="module")
def scratch(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("made_up")


# Each reader returns (card, quantity, cost of one in cents, already sold, consignor code) per row of their file.


def ohio_rows(path: Path) -> list[tuple]:
    rows = list(load_workbook(path).active.iter_rows(min_row=5, values_only=True))
    cards = [row for row in rows if row and row[0] and row[0] != "TOTAL PAID"]
    in_lot = [row for row in cards if "lot" in (row[5] or "")]
    lot_share = sum(cents(row[1]) for row in in_lot) // len(in_lot)
    return [(r[0], 1, lot_share if r in in_lot else cents(r[1]), bool(r[3]), None) for r in cards]


def texas_rows(path: Path) -> list[tuple]:
    rows = [row for row in read_csv(path)[3:] if row[0]]
    return [(r[1], int(r[2]), cents(r[3]) // int(r[2]), False, None) for r in rows]


def california_rows(path: Path) -> list[tuple]:
    book = load_workbook(path)
    on_hand = book["Binders"].iter_rows(min_row=2, values_only=True)
    gone = book["Gone (sold)"].iter_rows(min_row=2, values_only=True)
    return [(r[0], 1, cents(r[7]), False, None) for r in on_hand] + [(r[0], 1, cents(r[4]), True, None) for r in gone]


def oregon_rows(path: Path) -> list[tuple]:
    rows = [row for row in read_csv(path)[5:] if row[2]]
    return [(r[2], int(r[3].replace(",", "")), cents(r[4]), False, None) for r in rows]


def florida_rows(path: Path) -> list[tuple]:
    rows = [row for row in read_csv(path)[1:] if row[1]]
    return [(r[1], int(r[3].replace(",", "")), cents(r[5]), False, None if r[0] == "HOUSE" else r[0]) for r in rows]


def new_york_rows(path: Path) -> list[tuple]:
    return [(r[0], 1, cents(r[5]), r[7] == "SOLD", None) for r in read_csv(path)[1:]]


INVENTORY_READERS = {
    "ohio_one_person": ohio_rows,
    "texas_couple": texas_rows,
    "california_four": california_rows,
    "oregon_shop": oregon_rows,
    "florida_consignment": florida_rows,
    "new_york_big": new_york_rows,
}


def cards_in(item: str) -> list[str]:
    """One card, or every card of a run such as BS-00011:BS-00110."""
    if ":" not in item:
        return [item]
    first, last = (int(end.split("-")[1]) for end in item.split(":"))
    return [f"BS-{number:05d}" for number in range(first, last + 1)]


def statement_lines(name: str) -> tuple[list[int], int | None]:
    """Each line as money in (+) or out (-) in cents, and the last running balance where the layout prints one."""
    header, *rows = read_csv(ROOT / name / "statement.csv")
    column = {title: index for index, title in enumerate(header)}
    if "Trans Date" in column:  # credit card: a charge is positive there
        return [-cents(r[column["Amount"]]) for r in rows], None
    if "Net Amount" in column:  # Cash App lists failed payments too
        return [cents(r[column["Net Amount"]]) for r in rows if r[column["Status"]] == "COMPLETE"], None
    if "Amount" in column:
        return [cents(r[column["Amount"]]) for r in rows], cents(rows[-1][column["Running Bal"]])
    money_out, money_in = next(
        pair
        for pair in [("Withdrawals", "Deposits"), ("Debit", "Credit"), ("Money Out", "Money In")]
        if pair[0] in column
    )
    balance = cents(rows[-1][column["Balance"]]) if "Balance" in column else None
    return [cents(r[column[money_in]]) - cents(r[column[money_out]]) for r in rows], balance


def sales_tax(sale: dict, places: dict) -> tuple[int, int]:
    """(tax on this sale, how much of it sits inside the price)."""
    if "tax_place" not in sale:
        return 0, 0
    place = places[sale["tax_place"]]
    taxed = sale["price_cents"] + (sale.get("shipping_cents", 0) if place["taxes_shipping"] else 0)
    rate = Decimal(place["rate_percent"]) / 100
    if place["price_includes_tax"]:
        tax = taxed - half_up(taxed / (1 + rate))
        return tax, tax
    return half_up(taxed * rate), 0


def split(profit: int, percents: list[tuple[str, int]]) -> dict[str, int]:
    """Rounded down, then the spare cents to the largest share, and of equal ones to the owner listed first."""
    sign = -1 if profit < 0 else 1
    shares = {name: abs(profit) * percent // 100 for name, percent in percents}
    largest = max(percents, key=lambda owner: owner[1])[0]
    shares[largest] += abs(profit) - sum(shares.values())
    return {name: sign * share for name, share in shares.items()}


def work_out(name: str, scratch: Path) -> dict:
    """Everything expected.json holds, from the inventory, the month and the statement."""
    about, month = read_json(name, "about.json"), read_json(name, "month.json")
    rows = INVENTORY_READERS[name](inventory_path(name, scratch))
    cards = {card: (cost, consignor) for card, _, cost, _, consignor in rows}
    for purchase in month["purchases"]:
        assert purchase["cost_cents"] % purchase["cards"] == 0
        cards[purchase["id"]] = (purchase["cost_cents"] // purchase["cards"], None)
    left = Counter({card: quantity for card, quantity, _, sold, _ in rows if not sold})
    left.update({purchase["id"]: purchase["cards"] for purchase in month["purchases"]})

    places = {place["name"]: place for place in about["sales_tax"]["places"]}
    totals = Counter()
    owed = Counter()
    profit_by_date = Counter()
    received = {}
    cash = sum(account.get("opening_cents", 0) for account in about["accounts"] if account["kind"] == "cash")
    for sale in month["sales"]:
        tax, tax_inside = sales_tax(sale, places)
        price = sale["price_cents"] - tax_inside
        shipping, fee = sale.get("shipping_cents", 0), sale.get("fee_cents", 0)
        sold = [(card, quantity) for item, quantity in sale["items"] for card in cards_in(item)]
        cost = sum(cards[card][0] * quantity for card, quantity in sold)
        for card, quantity in sold:
            assert left[card] >= quantity, f"{name}: {card} sold without stock"
            left[card] -= quantity
        consignors = {cards[card][1] for card, _ in sold}
        assert len(consignors) == 1, "one sale, one owner of the cards"
        consignor = consignors.pop()
        if consignor:
            commission = half_up(Decimal(price * about["consignment"]["shop_keeps_percent"]) / 100)
            owed[consignor] += price - commission
            totals["commission_cents"] += commission
            earned = commission
        else:
            totals["sales_cents"] += price
            earned = price
        received[sale["id"]] = sale["price_cents"] + shipping + tax - tax_inside - fee
        if sale.get("paid") == "cash":
            cash += received[sale["id"]]
        totals.update(
            cards_sold=sum(quantity for _, quantity in sold),
            cost_of_sold_cents=cost,
            fees_cents=fee,
            shipping_charged_cents=shipping,
            sales_tax_cents=tax,
        )
        profit_by_date[sale.get("money_in", sale["date"])] += earned + shipping - cost - fee

    for trade in month.get("trades", []):
        # What they gave is sold for what it was worth; what they got came in at its own worth.
        tax, tax_inside = sales_tax(trade | {"price_cents": trade["worth_cents"]}, places)
        assert trade["gets_worth_cents"] + trade["cash_received_cents"] == trade["worth_cents"] + tax - tax_inside
        price, cost = trade["worth_cents"] - tax_inside, cards[trade["gives"]][0]
        left[trade["gives"]] -= 1
        left[trade["id"]] += 1
        cards[trade["id"]] = (trade["gets_worth_cents"], None)
        totals.update(cards_sold=1, sales_cents=price, cost_of_sold_cents=cost, sales_tax_cents=tax)
        totals.update(cards_bought=1, bought_cost_cents=trade["gets_worth_cents"])
        cash += trade["cash_received_cents"]
        profit_by_date[trade["date"]] += price - cost

    given_back = []
    for refund in month.get("refunds", []):
        [sale] = [sale for sale in month["sales"] if sale["id"] == refund["sale"]]
        tax, _ = sales_tax(sale | {"price_cents": refund["cents"], "shipping_cents": 0}, places)
        cost = cards[refund["card"]][0]
        assert refund["comes_back"]
        left[refund["card"]] += 1
        totals.subtract(cards_sold=1, sales_cents=refund["cents"], cost_of_sold_cents=cost, sales_tax_cents=tax)
        profit_by_date[refund["date"]] -= refund["cents"] - cost
        given_back.append(refund["cents"] + tax)

    # What a grader costs is part of what the card cost.
    grading = [sent["fee_cents"] + sent["shipping_cents"] for sent in month.get("grading", [])]

    # A drive is a cost of the last day of its month, when it is booked. The driver is owed it.
    for drive in month.get("drives", []):
        cost = half_up(Decimal(drive["miles"]) * drive["cents_a_mile"]) + drive["tolls_cents"]
        totals["expenses_cents"] += cost
        profit_by_date[about["month"] + "-31"] -= cost

    pay_runs = month.get("pay_runs", [])
    for spent in month["expenses"]:
        totals["expenses_cents"] += spent["cents"]
        profit_by_date[spent["date"]] -= spent["cents"]
    for run in pay_runs:
        totals["expenses_cents"] += run["gross_cents"] + run["employer_tax_cents"]
        profit_by_date[run["date"]] -= run["gross_cents"] + run["employer_tax_cents"]
    paid = month["purchases"] + month["expenses"]
    cash -= sum(p.get("cost_cents", p.get("cents")) for p in paid if p["paid"] == "cash")

    # Every statement line is explained, and everything paid through the account is on it.
    explained = [-p.get("cost_cents", p.get("cents")) for p in paid if p["paid"] == "statement"]
    explained += [sum(received[sale] for sale in payout["sales"]) for payout in month["payouts"]]
    explained += [-(run["gross_cents"] - run["withheld_cents"]) for run in pay_runs]
    explained += [-(run["withheld_cents"] + run["employer_tax_cents"]) for run in pay_runs]
    explained += [line["cents"] for line in month["other_lines"]]
    explained += [-cents_out for cents_out in [*given_back, *grading]]
    lines, balance = statement_lines(name)
    assert sorted(lines) == sorted(explained), f"{name}: statement and month disagree"
    account = about["accounts"][0]
    if account["kind"] == "credit card":
        closing = account["opening_owed_cents"] - sum(lines)
    else:
        closing = account["opening_cents"] + sum(lines)
    assert balance in (None, closing), f"{name}: running balance"

    profit = sum(profit_by_date.values())
    owners_by_date: dict[tuple, int] = Counter()
    for day, amount in profit_by_date.items():
        in_force = tuple(
            (owner["name"], owner["percent"])
            for owner in about["owners"]
            if owner.get("from", "0000") <= day <= owner.get("to", "9999")
        )
        assert sum(percent for _, percent in in_force) == 100
        owners_by_date[in_force] += amount
    shares = None
    if about["type"] != "S corporation":
        shares = Counter()
        for in_force, amount in owners_by_date.items():
            shares.update(split(amount, list(in_force)))
        assert sum(shares.values()) == profit
        shares = dict(shares)

    keys = ["cards_sold", "sales_cents", "shipping_charged_cents", "commission_cents", "cost_of_sold_cents"]
    keys += ["fees_cents", "expenses_cents", "sales_tax_cents"]
    stock_cost = sum(cards[card][0] * quantity for card, quantity in left.items()) + sum(grading)
    answers = {
        "inventory_file": {
            "cards": sum(row[1] for row in rows),
            "cost_cents": sum(row[1] * row[2] for row in rows),
            "already_sold": sum(row[1] for row in rows if row[3]),
            "in_stock": sum(row[1] for row in rows if not row[3]),
        },
        "month": {key: totals[key] for key in keys}
        | {
            "cards_bought": totals["cards_bought"] + sum(p["cards"] for p in month["purchases"]),
            "bought_cost_cents": totals["bought_cost_cents"] + sum(p["cost_cents"] for p in month["purchases"]),
            "profit_cents": profit,
        },
        "end_of_month": {"cards_left": sum(left.values()), "cost_left_cents": stock_cost},
        "owner_shares_cents": shares,
        "statement": {
            "lines": len(lines),
            "money_in_cents": sum(line for line in lines if line > 0),
            "money_out_cents": -sum(line for line in lines if line < 0),
            "closing_cents": closing,
        },
    }
    if owed:
        answers["owed_to_consignors_cents"] = dict(owed)
    if any(a["kind"] == "cash" for a in about["accounts"]):
        answers["cash_box_closing_cents"] = cash
    return answers


@pytest.mark.parametrize("name", BUSINESSES)
def test_expected_answers_follow_from_the_files(name: str, scratch: Path) -> None:
    expected = read_json(name, "expected.json")
    expected.pop("statement_note", None)
    assert work_out(name, scratch) == expected


def test_all_six_are_there_and_none_of_them_is_us(scratch: Path) -> None:
    assert BUSINESSES == sorted(INVENTORY_READERS)
    text = [
        path.read_text(encoding="utf-8-sig")
        for path in ROOT.rglob("*")
        if path.suffix in {".csv", ".json", ".md", ".py"}
    ]
    for name in BUSINESSES:
        path = inventory_path(name, scratch)
        if path.suffix == ".xlsx":
            text += [str(row) for sheet in load_workbook(path) for row in sheet.iter_rows(values_only=True)]
        else:
            text.append(path.read_text(encoding="utf-8-sig"))
    everything = " ".join(text).lower()
    for ours in ("jesse", "jaren", "lucas", "jlj", "cardlot llc", "michigan"):
        assert ours not in everything, ours
