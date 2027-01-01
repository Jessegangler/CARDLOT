"""The one big check: two made-up weeks at CARDLOT, from buying a lot to the last return, through the same doors the
screens use. If the cards, the money, the tax and the profit all come out as worked out by hand, we trust it.

Every full run includes it. On its own: ``pytest -q tests/test_big_scenario.py``. When it fails, fix the app. Change an
expected figure only when the owners changed how something works. See "The big scenario" in .claude/skills/build-a-change.

The figures, worked out by hand in dollars. Michigan sales tax is 6%, inside the price at a show:

    Card            Cost                       Sold for, before tax                    Profit
    Ace and Bat     60 + 40       = 100.00     159.00 for both, 9.00 tax   = 150.00     50.00
    Cap             20 + 25 grade =  45.00     106.00 in a trade, 6.00 tax = 100.00     55.00
    Dug             from the pile =   5.00     20.00, then returned                      0
    Elm             106 - 26 cash =  80.00     120.00 to Ohio, no tax                   40.00
    Fox             bought there  =  30.00     60.00, the shop keeps 12.00  =  48.00     18.00
    Gil             not ours                   100.00, the owner gets 80.00 =  20.00     20.00
    5 small cards   5 x 0.10      =   0.50     10.60, 0.60 tax             =  10.00      9.50
    Shipping of the lot, an expense when it is paid                                   - 12.00
    10 small cards given away, as advertising                                          - 1.00
                                                                                       ------
                                                                                       179.50
"""

import pytest
from conftest import sign_in
from test_card_shows import URL as SHOWS
from test_card_shows import balances, buy, finished, sale

EVENTS = "/api/bookkeeping/events"
PILE = "/api/inventory/low-value"
LOT = "TEST Smith collection"
BOUGHT, SHOW_DAY, AFTER = "2026-12-01", "2026-12-12", "2026-12-14"
BY_BANK = {"method": "bank"}


@pytest.fixture
def ask(client):
    """Does one step as the approver, and stops the story when CARDLOT refuses it."""
    headers = sign_in(client, "test-approver")

    def step(method, path, body=None, **params):
        answer = client.request(method, path, json=body, params=params, headers=headers)
        assert answer.is_success, f"{method} {path}: {answer.text}"
        return answer.json()

    step.headers = headers
    return step


# The owners' capital after the $179.50 is split; the first one also put in $1,000. The odd cent goes to the first.
OUR_THIRDS = {
    "Capital Account - Jesse Gangler": 100000 + 5984,
    "Capital Account - Lucas Shook": 5983,
    "Capital Account - Jaren Sposato": 5983,
}
OTHER_OWNERS = {"Ann": 40, "Bo": 30, "Cy": 20, "Di": 10}
OTHER_SHARES = {
    "Capital Account - Ann": 100000 + 7180,
    "Capital Account - Bo": 5385,
    "Capital Account - Cy": 3590,
    "Capital Account - Di": 1795,
}


@pytest.fixture(params=["our thirds", "other owners"])
def owners(request, ask):
    """Who puts the first money in, and what each has after the profit split. The second run has another
    business: four owners with 40, 30, 20 and 10 percent."""
    if request.param == "our thirds":
        return "jesse", OUR_THIRDS
    shares = [{"name": name, "share": percent * 6300} for name, percent in OTHER_OWNERS.items()]
    ask("PUT", "/api/business/owners/shares", {"shares": shares})
    return "ann", OTHER_SHARES


def test_two_weeks_at_cardlot(client, ask, owners):
    partner, capital_after_split = owners
    ace, bat, cap, dug = buy_a_lot_and_log_its_cards(ask, partner)
    elm, fox = work_a_card_show(client, ask, ace, bat, cap, dug)
    take_dug_back_and_sell_elm(ask, dug, elm)
    sell_on_consignment_both_ways(ask, fox)

    # The cards: Dug is here, the other five are gone, and 200 - 5 - 10 small ones are left.
    status = {card: ask("GET", f"/api/inventory/cards/{card}")["status"] for card in (ace, bat, cap, dug, elm, fox)}
    assert [card for card, now in status.items() if now == "sold"] == [ace, bat, cap, elm, fox]
    assert status[dug] == "hold"
    pile = ask("GET", PILE)
    assert (pile["cards"], pile["cost_cents"]) == (185, 1850)
    assert pile["books"]["difference_cents"] == 0  # the books hold exactly what the cards here cost

    # The money, account by account. Income and what we owe are negative.
    assert balances(client) == {
        # Put in, less the lot, the small cards, grading and the cash box, plus what the shop paid.
        "JLJCARDLOT LLC": 100000 - 13200 - 2500 - 2500 - 10000 + 4800,
        "Cash-on-Hand": 26060,  # what was counted: 5.00 short
        "PayPal": 12000,
        "Venmo": 10600 - 8000,  # Gil, less the owner's part
        "Card Inventory": 500 + 1850,  # Dug and the pile
        "Sales Tax": -(900 + 60 + 600 + 600),  # Dug's 1.20 went back to the buyer
        next(iter(capital_after_split)): -100000,
        "Sale of Goods": -(38000 + 6000),
        "Consignment Fees Earned": -2000,
        "Cost of Goods Sold": 10000 + 4500 + 8000 + 50 + 3000,
        "Commissions Paid": 1200,
        "Shipping & Postage Expense": 1200,
        "Advertising": 100,
        "Clearing Account": 500,
    }
    quarter = ask("GET", "/api/bookkeeping/sales-tax/MI/2026-Q4")
    assert (quarter["taxable_cents"], quarter["other_states_cents"]) == (36000, 12000)
    assert quarter["tax_owed_cents"] == 2160

    # The lot: 120 for the logged cards, 25 for the small ones and 25 for grading.
    [lot] = [each for each in ask("GET", "/api/performance/lots") if each["lot"] == LOT]
    assert (lot["cost_cents"], lot["cards_in_stock"]) == (12000 + 2500 + 2500, 1)
    # Ace, Bat and Cap brought in 150 and 100. Performance has the profit on every card in the table above.
    assert (lot["cards_sold"], lot["received_cents"], lot["sales_missing"]) == (3, 25000, 0)
    sales = ask("GET", "/api/performance/sales", date_from=BOUGHT, date_to="2026-12-31")
    assert sum(sale["profit_cents"] for sale in sales) == 5000 + 5500 + 4000 + 1800 + 2000

    # A business that turns every part off (#492) keeps every figure.
    before = figures(client, ask)
    for part in ask("GET", "/api/business/features"):
        ask("PUT", f"/api/business/features/{part['key']}", {"on": False})
    assert figures(client, ask) == before

    ask("POST", "/api/bookkeeping/year-end/2026/profit-split")
    after = balances(client)
    assert {name: -cents for name, cents in after.items() if name.startswith("Capital Account")} == capital_after_split


def figures(client, ask):
    """What the books, the tax, the year's end and the profit say."""
    dates = {"date_from": BOUGHT, "date_to": "2026-12-31"}
    return [
        balances(client),
        ask("GET", "/api/bookkeeping/dashboard"),
        ask("GET", "/api/bookkeeping/sales", **dates),
        ask("GET", "/api/bookkeeping/year-end/2026/summary"),
        ask("GET", "/api/bookkeeping/sales-tax/MI/2026-Q4"),
        ask("GET", "/api/performance/lots"),
        ask("GET", "/api/performance/sales", **dates),
        [c for c in ask("GET", "/api/bookkeeping/periods/2026-12/close-checks") if c["blocking"]],
    ]


def buy_a_lot_and_log_its_cards(ask, partner):
    """An owner puts in $1,000. A lot of three good cards and 201 small ones comes in, one small one turns out to be
    better, and one card goes to the grader and back."""
    put_in = {"entry_date": BOUGHT, "partner": partner, "contribution_type": "cash", "value_cents": 100000}
    ask("POST", f"{EVENTS}/contribution", put_in | {"how_valued": "TEST bank transfer", "post_now": True})
    prices = {"TEST Ace": 6000, "TEST Bat": 4000, "TEST Cap": 2000}
    lot = {
        "entry_date": BOUGHT,
        "reference": "TEST lot",
        "cards": [{"description": title, "price_cents": cents} for title, cents in prices.items()],
        "cards_total_cents": 12000,
        "shipping_cents": 1200,
        "payment": BY_BANK,
        "lot": LOT,
        "post_now": True,
    }
    ace, bat, cap = [card["id"] for card in ask("POST", f"{EVENTS}/purchase", lot)["cards"]]
    small = {"move_date": BOUGHT, "cards": 201, "cost_cents": 2500, "payment": BY_BANK, "lot": LOT, "post_now": True}
    ask("POST", f"{PILE}/add", small)
    better = {"move_date": BOUGHT, "card": {"description": "TEST Dug", "price_cents": 500}, "lot": LOT}
    dug = ask("POST", f"{PILE}/cards", better)["card_id"]

    grading = {"entry_date": "2026-12-02", "reference": "TEST grading", "card_ids": [cap], "fee_per_card_cents": 2500}
    ask("POST", f"{EVENTS}/grading", grading | {"payment": BY_BANK, "grader": "PSA", "post_now": True})
    back = {"returned_date": "2026-12-10", "cards": [{"card_id": cap, "grade": "9", "cert_number": "TEST-1"}]}
    ask("POST", "/api/inventory/grading/received", back)
    return ace, bat, cap, dug


def work_a_card_show(client, ask, ace, bat, cap, dug):
    """$100 in the box. Two cards to one person, a typing mistake put right, a trade with cash to us, a Venmo sale and
    a buy. The count is $5 short, and nothing is in the books before the final OK."""
    accounts = {account["name"]: account["id"] for account in ask("GET", "/api/bookkeeping/accounts")}
    box = {"from_account_id": accounts["JLJCARDLOT LLC"], "to_account_id": accounts["Cash-on-Hand"]}
    ask("POST", f"{EVENTS}/transfer", box | {"entry_date": SHOW_DAY, "amount_cents": 10000, "post_now": True})
    show = {"client_id": "test-show-1", "name": "TEST show", "show_date": SHOW_DAY, "start_cash_cents": 10000}
    path = f"{SHOWS}/{ask('POST', SHOWS, show)['id']}"
    before = balances(client)

    ask("POST", f"{path}/sales", sale(ace, bat, total=15900))
    fifty = {"client_id": "test-sale-2", "payment_method": "show_cash", "total_cents": 1060, "cards": [{"count": 50}]}
    ask("POST", f"{path}/sales", fifty)
    ask("PUT", f"{path}/sales/test-sale-2", fifty | {"client_id": "test-sale-3", "cards": [{"count": 5}]})
    trade = {
        "client_id": "test-trade-1",
        "cards_out": [{"card_id": cap, "credit_cents": 10600}],
        "cards_in": [{"description": "TEST Elm", "price_cents": 8000}],
        "cash_received_cents": 2600,
    }
    ask("POST", f"{path}/trades", trade)
    ask("POST", f"{path}/sales", sale(dug, total=2120, key="test-sale-4", paid="venmo"))
    now = ask("POST", f"{path}/buys", buy("TEST Fox", total=3000))
    assert now["expected_cash_cents"] == 10000 + 15900 + 1060 + 2600 - 3000
    assert balances(client) == before

    finished(client, ask.headers, path, now["expected_cash_cents"] - 500)
    cards = {line["description"]: line["card_id"] for deal in now["buys"] for line in deal["cards"]}
    return cards["TEST Elm"], cards["TEST Fox"]


def take_dug_back_and_sell_elm(ask, dug, elm):
    """The Venmo buyer sends the card back and gets the money back. Elm goes to Ohio, and 10 small cards are given
    away."""
    records = ask("GET", "/api/bookkeeping/sale-records")
    [(sale_id, item_id)] = [(each["id"], i["id"]) for each in records for i in each["items"] if i["card_id"] == dug]
    refund = {"refunds": [{"sale_item_id": item_id, "amount_cents": 2000}]}
    ask("POST", f"{EVENTS}/sales/{sale_id}/refund", refund | {"entry_date": AFTER, "post_now": True})
    came_back = {"entry_date": AFTER, "condition_ok": True, "post_now": True}
    ask("POST", f"{EVENTS}/sale-items/{item_id}/return-received", came_back)

    message = {"entry_date": AFTER, "reference": "TEST DM", "cards": [{"card_id": elm, "price_cents": 12000}]}
    ask("POST", f"{EVENTS}/direct-sale", message | {"payment_method": "paypal", "buyer_state": "OH", "post_now": True})
    ask("POST", f"{PILE}/giveaways", {"move_date": AFTER, "cards": 10, "post_now": True})


def sell_on_consignment_both_ways(ask, fox):
    """A shop sells Fox for us and pays us. We sell Gil for its owner, and pay them."""
    twenty_percent = {"start_date": AFTER, "fee_basis_points": 2000}
    out = ask("POST", "/api/consignments/out", twenty_percent | {"name": "TEST Shop", "cards": [{"card_id": fox}]})
    deal = out["consignment"]
    sold = {"card_id": fox, "sale_date": AFTER, "price_cents": 6000, "post_now": True}
    ask("POST", f"/api/consignments/{deal['id']}/sold", sold)
    settle = {"paid_date": AFTER, "post_now": True}
    shop = {"contact_id": deal["contact_id"], "direction": "out", "amount_cents": 4800, "payment_method": "bank"}
    ask("POST", "/api/consignments/payments", settle | shop)

    cards = [{"description": "TEST Gil"}]
    deal = ask("POST", "/api/consignments/in", twenty_percent | {"name": "TEST Owner", "cards": cards})["consignment"]
    message = {"entry_date": AFTER, "reference": "TEST Gil", "payment_method": "venmo", "buyer_state": "MI"}
    gil = [{"card_id": deal["cards"][0]["card_id"], "price_cents": 10000}]
    ask("POST", f"{EVENTS}/direct-sale", message | {"cards": gil, "post_now": True})
    owner = {"contact_id": deal["contact_id"], "direction": "in", "amount_cents": 8000, "payment_method": "venmo"}
    ask("POST", "/api/consignments/payments", settle | owner)
    assert all(each["open_cents"] == 0 for each in ask("GET", "/api/consignments")["balances"])
