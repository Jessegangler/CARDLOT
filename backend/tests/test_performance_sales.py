"""Sales and expenses for the Performance tab: GET /api/performance/sales and /expenses."""

from datetime import date

from conftest import account_id, get_user, sign_in
from sqlalchemy import select

from cardlot.models import AuditLog, Card, CardStatus, Channel
from cardlot.services import problems, sales
from cardlot.services.accounts import PaymentMethod
from cardlot.services.completed_sales import completed_sales
from cardlot.services.inventory_summary import LotReturn, SoldFigures, inventory_summary
from cardlot.services.lots import LotFigures, lot_figures
from cardlot.services.performance import DataCheck, data_check

BANK = "JLJCARDLOT LLC"
TODAY = date(2026, 12, 21)
YEAR = {"date_from": "2026-01-01", "date_to": "2026-12-31"}


def sheet_card(number, **fields):
    defaults = {
        "status": CardStatus.SOLD,
        "cost_cents": 200,
        "lot": "TEST lot",
        "purchase_date": date(2026, 12, 1),
        "sheet_sold_date": date(2026, 12, 11),
        "sheet_sold_price_cents": 900,
        "sheet_sold_net_cents": 750,
    }
    return Card(serial=f"CL-{number:06d}", description=f"TEST card {number}", **(defaults | fields))


def sell(session, card, price_cents, sale_date):
    session.add(card)
    session.flush()
    return sales.record_direct_sale(
        session,
        get_user(session, "test-approver"),
        entry_date=sale_date,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, price_cents)],
        payment_method=PaymentMethod.PAYPAL,
        buyer_state="OH",
    )


def app_card(number):
    return Card(serial=f"CL-{number:06d}", description=f"TEST card {number}", cost_cents=1000, sport="Hockey")


def test_sales_from_the_sheet_and_from_the_app_are_one_list(session):
    session.add_all(
        [sheet_card(1), sheet_card(2, sold_channel=Channel.TRADE, sheet_sold_date=date(2026, 5, 1), purchase_date=None)]
    )
    sell(session, app_card(3), 1500, date(2026, 12, 5))
    cancelled = sell(session, app_card(4), 9900, date(2026, 12, 6))
    problems.cancel_sale(session, get_user(session, "test-approver"), sale_id=cancelled.id, entry_date=TODAY)

    found = completed_sales(session, date(2026, 5, 1), TODAY)
    assert [(sale.serial, sale.channel, sale.price_cents, sale.profit_cents, sale.days_to_sell) for sale in found] == [
        ("CL-000002", "trade", 900, 550, None),
        ("CL-000003", "direct", 1500, 500, None),
        ("CL-000001", "unknown", 900, 550, 10),
    ]
    assert [sale.serial for sale in completed_sales(session, date(2026, 12, 6), TODAY)] == ["CL-000001"]


def test_each_sale_carries_the_cards_saved_details(session):
    card = sheet_card(1, player="TEST Player", team="TEST Team", year="2024-25", is_rookie=True)
    session.add_all([card, sheet_card(2)])
    session.flush()
    found = {sale.serial: sale for sale in completed_sales(session, date(2026, 5, 1), TODAY)}
    assert (found["CL-000001"].player, found["CL-000001"].team, found["CL-000001"].year) == (
        "TEST Player",
        "TEST Team",
        "2024-25",
    )
    assert found["CL-000001"].rookie is True
    assert (found["CL-000002"].player, found["CL-000002"].rookie) == ("", False)


def test_the_inventory_dashboard_counts_sheet_sales(session):
    session.add_all([sheet_card(1), sheet_card(2, status=CardStatus.HOLD, sheet_sold_date=None, cost_cents=300)])
    session.flush()
    summary = inventory_summary(session, TODAY)
    assert summary.sold_this_month == SoldFigures(cards=1, sales_cents=900, profit_cents=550)
    assert (summary.sell_through_percent, summary.average_days_to_sell) == (50, 10)
    assert summary.lot_returns == [LotReturn("TEST lot", 50)]


def test_expenses_leave_out_card_cost_and_drafts(client):
    headers = sign_in(client, "test-approver")

    def spend(account_code, amount_cents, day, post=True):
        with client.app.state.session_factory() as session:
            expense, bank = account_id(session, account_code), account_id(session, BANK)
        body = {
            "entry_date": day,
            "reference": "TEST expense",
            "lines": [
                {"account_id": expense, "debit_cents": amount_cents},
                {"account_id": bank, "credit_cents": amount_cents},
            ],
        }
        entry = client.post("/api/bookkeeping/entries", json=body, headers=headers)
        assert entry.status_code == 200, entry.text
        if post:
            url = f"/api/bookkeeping/entries/{entry.json()['id']}/post"
            assert client.post(url, headers=headers).status_code == 200

    spend("6041", 300, "2026-11-02")
    spend("6041", 200, "2026-11-20")
    spend("5300", 900, "2026-11-20")
    spend("5000", 5000, "2026-11-20")
    spend("6041", 100, "2026-12-01")
    spend("6041", 7700, "2026-12-01", post=False)

    rows = client.get("/api/performance/expenses", params=YEAR, headers=headers).json()
    assert [(row["month"], row["code"], row["amount_cents"]) for row in rows] == [
        ("2026-11", "5300", 900),
        ("2026-11", "6041", 500),
        ("2026-12", "6041", 100),
    ]


def test_a_backwards_range_is_refused(client):
    headers = sign_in(client, "test-approver")
    backwards = {"date_from": "2026-12-31", "date_to": "2026-01-01"}
    for path in ("sales", "expenses"):
        response = client.get(f"/api/performance/{path}", params=backwards, headers=headers)
        assert response.status_code == 400, response.text


def test_a_sheet_sale_without_its_net_counts_the_price_and_says_so(session):
    session.add_all([sheet_card(1), sheet_card(2, sheet_sold_net_cents=None)])
    sell(session, app_card(3), 1500, TODAY)
    found = completed_sales(session, date(2026, 12, 1), TODAY)
    # The app sale is PayPal with no fee entered yet, so its profit is before fees (#272).
    assert [(sale.net_cents, sale.fees_known) for sale in found] == [(750, True), (900, False), (1500, False)]


def test_the_data_check_counts_what_is_there_and_what_is_missing(session):
    assert data_check(session) == DataCheck(
        cards=0, recorded_sales=0, sold_without_sale=0, booked_expenses=0, booked_purchases=0
    )
    no_sale = {"sheet_sold_date": None, "sheet_sold_price_cents": None, "sheet_sold_net_cents": None}
    session.add_all(
        [
            sheet_card(1),
            sheet_card(2, **no_sale),
            sheet_card(3, sold_channel=Channel.WHATNOT, **no_sale),
            sheet_card(4, sold_channel=Channel.TRADE, **no_sale),
        ]
    )
    sell(session, app_card(5), 1500, TODAY)
    check = data_check(session)
    assert (check.cards, check.recorded_sales, check.sold_without_sale) == (5, 2, 1)


def test_a_lot_is_paid_back_on_the_day_its_sales_pass_its_cost(session):
    in_stock = {"status": CardStatus.LISTED, "sheet_sold_date": None, "listed_price_cents": 700, "group_count": 3}
    session.add_all(
        [
            sheet_card(1, sheet_sold_date=date(2026, 12, 11)),
            sheet_card(2, sheet_sold_date=date(2026, 12, 5)),
            sheet_card(3, cost_cents=500, **in_stock),
            sheet_card(4, lot="TEST waiting", cost_cents=5000, sheet_sold_date=None),
            sheet_card(5, lot=""),
        ]
    )
    session.flush()
    paid_back, waiting = lot_figures(session)
    assert paid_back == LotFigures(
        lot="TEST lot",
        bought_on=date(2026, 12, 1),
        cards_sold=2,
        cards_lost=0,
        cards_in_stock=3,
        cost_cents=900,
        logged_paid_cents=900,
        grading_cents=0,
        low_value_cost_cents=0,
        low_value_cards=None,
        low_value_worth_cents=0,
        part_of=None,
        part_of_bought_cents=None,
        received_cents=1500,
        in_stock_cost_cents=500,
        listed_value_cents=700,
        paid_back_on=date(2026, 12, 11),
        sales_missing=0,
    )
    assert (waiting.sales_missing, waiting.received_cents, waiting.paid_back_on) == (1, 0, None)


def test_sheet_sales_can_be_given_their_channel(client):
    headers = sign_in(client, "test-approver")
    with client.app.state.session_factory() as session:
        session.add_all([sheet_card(1), sheet_card(2), sheet_card(3, sheet_sold_date=None)])
        session.commit()
    url = "/api/performance/sheet-channel"
    saved = client.put(url, json={"card_ids": [1, 2], "channel": "whatnot"}, headers=headers)
    assert saved.json() == {"changed": 2}
    rows = client.get("/api/performance/sales", params=YEAR, headers=headers).json()
    assert [row["channel"] for row in rows] == ["whatnot", "whatnot"]
    # They are history, not waiting for a Whatnot payout.
    summary = client.get("/api/inventory/summary", headers=headers).json()
    assert summary["attention"]["whatnot_awaiting_payout"] == 0

    assert client.put(url, json={"card_ids": [3], "channel": "ebay"}, headers=headers).status_code == 400
    assert client.put(url, json={"card_ids": [1], "channel": "none"}, headers=headers).status_code == 422
    accountant = sign_in(client, "test-accountant")
    assert client.put(url, json={"card_ids": [1], "channel": "ebay"}, headers=accountant).status_code == 403


NO_GOALS = dict.fromkeys(("sales", "profit", "cards", "days", "gross", "margin", "average", "fee_rate"))


def test_goals_are_kept_changed_one_at_a_time_and_taken_away(client):
    headers = sign_in(client, "test-approver")
    url = "/api/performance/goals"
    assert client.get(url, headers=headers).json() == NO_GOALS
    client.put(url, json={"sales": 150000, "cards": 20, "days": 30, "fee_rate": 13}, headers=headers)
    assert client.put(url, json={"cards": None}, headers=headers).status_code == 200
    assert client.get(url, headers=headers).json() == NO_GOALS | {"sales": 150000, "days": 30, "fee_rate": 13}
    assert client.put(url, json={"sales": 0}, headers=headers).status_code == 422
    assert client.put(url, json={"margin": 101}, headers=headers).status_code == 422
    accountant = sign_in(client, "test-accountant")
    assert client.put(url, json={"sales": 1}, headers=accountant).status_code == 403


def test_quarterly_and_yearly_goals_are_kept_on_the_server_apart_from_the_monthly_ones(client):
    headers = sign_in(client, "test-approver")
    url = "/api/performance/goals"
    client.put(url, json={"sales": 150000}, headers=headers)
    assert client.put(
        url, params={"period": "year"}, json={"sales": 2000000, "cards": 400}, headers=headers
    ).json() == NO_GOALS | {"sales": 2000000, "cards": 400}
    client.put(url, params={"period": "quarter"}, json={"profit": 90000}, headers=headers)

    other_partner = sign_in(client, "test-accountant")  # anyone signed in sees the same goals
    assert client.get(url, params={"period": "year"}, headers=other_partner).json()["sales"] == 2000000
    assert client.get(url, params={"period": "quarter"}, headers=other_partner).json() == NO_GOALS | {"profit": 90000}
    assert client.get(url, headers=other_partner).json()["sales"] == 150000

    client.put(url, params={"period": "year"}, json={"cards": None}, headers=headers)
    assert client.get(url, params={"period": "year"}, headers=headers).json()["cards"] is None
    assert client.put(url, params={"period": "decade"}, json={"sales": 1}, headers=headers).status_code == 422
    assert client.put(url, params={"period": "year"}, json={"sales": 1}, headers=other_partner).status_code == 403

    with client.app.state.session_factory() as session:
        logged = session.scalars(select(AuditLog.detail).where(AuditLog.action == "goal.set")).all()
    assert "year: none -> 2000000" in logged and "month: none -> 150000" in logged


def test_an_old_period_keeps_the_goal_it_had(client, monkeypatch):
    """#516: a new target starts with the period we are in and leaves earlier ones alone."""
    from cardlot.services import business

    headers = sign_in(client, "test-approver")
    url = "/api/performance/goals"

    def set_on(day, target):
        monkeypatch.setattr(business, "today", lambda session: day)
        assert client.put(url, json={"sales": target}, headers=headers).status_code == 200

    set_on(date(2026, 11, 20), 100000)
    set_on(date(2026, 12, 2), 150000)
    set_on(date(2026, 12, 30), 160000)
    set_on(date(2027, 1, 5), None)
    history = client.get(f"{url}/history", headers=headers).json()
    assert [(row["starts"], row["target"]) for row in history] == [
        ("2026-11-01", 100000),
        ("2026-12-01", 160000),
        ("2027-01-01", None),
    ]
