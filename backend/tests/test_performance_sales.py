"""Sales and expenses for the Performance tab: GET /api/performance/sales and /expenses."""

from datetime import date

from conftest import account_id, get_user, sign_in

from cardlot.models import Card, CardStatus, Channel
from cardlot.services import problems, sales
from cardlot.services.accounts import PaymentMethod
from cardlot.services.completed_sales import completed_sales
from cardlot.services.inventory_summary import LotReturn, SoldFigures, inventory_summary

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
